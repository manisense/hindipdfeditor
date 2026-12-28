import {
  AI_API_VERSION,
  type OcrLineResult,
  type OcrRequest,
  type OcrResponse,
  type TranslationRequest,
  type TranslationResponse,
} from "@hindipdfeditor/translation-contract";

import type { Env } from "./env";
import { ApiError } from "./errors";
import { translateLines } from "./translation";

const GEMINI_ENDPOINT =
  "https://generativelanguage.googleapis.com/v1beta/interactions";

type InteractionResponse = {
  steps?: { type?: string; content?: { type?: string; text?: string }[] }[];
  error?: { message?: string };
};

function interactionText(value: unknown): string {
  const response = value as InteractionResponse;
  if (response.error?.message) throw new Error(response.error.message);
  const text = response.steps
    ?.filter((step) => step.type === "model_output")
    .flatMap((step) => step.content ?? [])
    .filter((content) => content.type === "text")
    .map((content) => content.text ?? "")
    .join("")
    .trim();
  if (!text) throw new Error("Gemini returned no text output");
  return text;
}

type GeminiCall = { model: string; attempts: number; timeoutMs: number };

async function geminiRequest(
  env: Env,
  body: Record<string, unknown>,
  fetchImpl: typeof fetch,
  call: GeminiCall = {
    model: env.GEMINI_MODEL,
    attempts: 2,
    timeoutMs: 30_000,
  },
): Promise<unknown> {
  const last = call.attempts - 1;
  for (let attempt = 0; attempt <= last; attempt += 1) {
    let response: Response;
    try {
      response = await fetchImpl(GEMINI_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": env.GEMINI_API_KEY,
        },
        body: JSON.stringify({
          model: call.model,
          store: false,
          ...body,
        }),
        signal: AbortSignal.timeout(call.timeoutMs),
      });
    } catch {
      if (attempt < last) continue;
      throw new ApiError(
        "TEMPORARILY_UNAVAILABLE",
        "Gemini is temporarily unavailable.",
        503,
        true,
      );
    }
    const json: unknown = await response.json().catch(() => null);
    if (response.ok) return json;
    if (attempt < last && [429, 500, 503, 504].includes(response.status))
      continue;
    if (response.status === 429) {
      throw new ApiError(
        "RATE_LIMITED",
        "Gemini capacity is temporarily limited. Please retry.",
        429,
        true,
      );
    }
    throw new ApiError(
      "TEMPORARILY_UNAVAILABLE",
      "Gemini could not complete this request.",
      503,
      true,
    );
  }
  throw new ApiError(
    "TEMPORARILY_UNAVAILABLE",
    "Gemini is temporarily unavailable.",
    503,
    true,
  );
}

/** Translation models to try in order: `GEMINI_TRANSLATION_MODELS` (comma list), else `GEMINI_MODEL`. */
function translationModels(env: Env): string[] {
  const listed = (env.GEMINI_TRANSLATION_MODELS ?? "")
    .split(",")
    .map((model) => model.trim())
    .filter(Boolean);
  return listed.length > 0 ? listed : [env.GEMINI_MODEL];
}

/**
 * Time allowed per Gemini try, in ms, for `lineCount` lines. A chunk of up to 5 lines may follow a
 * 12 s Workers AI timeout and be tried on two models, which must fit the apps' 35 s timeout.
 */
export function geminiTimeoutMs(lineCount: number): number {
  return lineCount <= 5 ? 9_000 : 15_000;
}

/**
 * Translates with Gemini's fast models and minimal thinking. A busy
 * (429/503), timed-out or malformed answer hands over to the next model.
 */
export async function translateWithGemini(
  request: TranslationRequest,
  env: Env,
  fetchImpl: typeof fetch,
): Promise<TranslationResponse> {
  const models = translationModels(env);
  // A lone model keeps one retry; with several, a busy model hands over instead.
  const attempts = models.length === 1 ? 2 : 1;
  let lastError: unknown;
  for (const model of models) {
    try {
      return await translateLines(request, {
        name: model,
        label: "Gemini",
        generate: async ({ system, input, schema }) =>
          interactionText(
            await geminiRequest(
              env,
              {
                system_instruction: system,
                input,
                generation_config: { thinking_level: "minimal" },
                response_format: {
                  type: "text",
                  mime_type: "application/json",
                  schema,
                },
              },
              fetchImpl,
              {
                model,
                attempts,
                timeoutMs: geminiTimeoutMs(request.lines.length),
              },
            ),
          ),
      });
    } catch (error) {
      lastError = error;
      if (!(error instanceof ApiError) || !error.retryable) throw error;
    }
  }
  throw lastError;
}

export async function ocrWithGemini(
  request: OcrRequest,
  env: Env,
  fetchImpl: typeof fetch,
): Promise<OcrResponse> {
  const json = await geminiRequest(
    env,
    {
      input: [
        {
          type: "text",
          text: "Read every printed Hindi and English line. Return exact transcription and box_2d as [ymin,xmin,ymax,xmax] normalized 0-1000. Return no commentary.",
        },
        {
          type: "image",
          mime_type: request.mimeType,
          data: request.imageBase64,
        },
      ],
      generation_config: { temperature: 0, thinking_level: "minimal" },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            lines: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  text: { type: "string" },
                  box_2d: { type: "array", items: { type: "number" } },
                },
                required: ["text", "box_2d"],
              },
            },
          },
          required: ["lines"],
        },
      },
    },
    fetchImpl,
  );
  let lines: OcrLineResult[];
  try {
    const parsed = JSON.parse(interactionText(json)) as { lines?: unknown };
    if (!Array.isArray(parsed.lines)) throw new Error("lines was not an array");
    lines = parsed.lines.map((entry) => {
      const line = entry as { text?: unknown; box_2d?: unknown };
      if (
        typeof line.text !== "string" ||
        line.text.trim() === "" ||
        !Array.isArray(line.box_2d) ||
        line.box_2d.length !== 4 ||
        !line.box_2d.every(
          (coordinate) =>
            typeof coordinate === "number" &&
            coordinate >= 0 &&
            coordinate <= 1000,
        )
      ) {
        throw new Error("invalid OCR line");
      }
      const [yMin, xMin, yMax, xMax] = line.box_2d as [
        number,
        number,
        number,
        number,
      ];
      if (yMax <= yMin || xMax <= xMin) throw new Error("invalid OCR box");
      return { text: line.text.trim(), box_2d: [yMin, xMin, yMax, xMax] };
    });
  } catch {
    throw new ApiError(
      "INVALID_OUTPUT",
      "Gemini returned invalid OCR geometry.",
      502,
      true,
    );
  }
  return {
    version: AI_API_VERSION,
    requestId: request.requestId,
    model: env.GEMINI_MODEL,
    lines,
  };
}
