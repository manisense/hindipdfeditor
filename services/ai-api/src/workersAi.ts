import type {
  TranslationRequest,
  TranslationResponse,
} from "@hindipdfeditor/translation-contract";

import type { Env } from "./env";
import { ApiError } from "./errors";
import { translateLines } from "./translation";

// Lines per request are capped at 40, so a full answer fits well inside this.
const MAX_OUTPUT_TOKENS = 4096;
// A 5-line call takes ~5 s; this leaves room for a Gemini fallback inside the
// apps' 35 s request timeout.
const CALL_TIMEOUT_MS = 12_000;

type WorkersAiOutput = {
  response?: unknown;
  choices?: { message?: { content?: unknown } }[];
};

/** Keeps the schema to types and required fields; Workers AI's guided JSON rejects some keywords. */
function plainSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(plainSchema);
  if (!value || typeof value !== "object") return value;
  const dropped = new Set([
    "additionalProperties",
    "enum",
    "minItems",
    "maxItems",
  ]);
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !dropped.has(key))
      .map(([key, entry]) => [key, plainSchema(entry)]),
  );
}

function outputText(value: unknown): string {
  const output = value as WorkersAiOutput;
  const raw = output?.response ?? output?.choices?.[0]?.message?.content;
  if (raw && typeof raw === "object") return JSON.stringify(raw);
  if (typeof raw !== "string" || raw.trim() === "")
    throw new ApiError(
      "INVALID_OUTPUT",
      "Workers AI returned no text output.",
      502,
      true,
    );
  return raw
    .trim()
    .replace(/^```(?:json)?\s*/u, "")
    .replace(/\s*```$/u, "");
}

/** True when this Worker has a Workers AI binding and a model to call. */
export function workersAiConfigured(env: Env): boolean {
  return Boolean(env.AI && env.WORKERS_AI_MODEL);
}

/** Translates document lines with the Workers AI model named in `WORKERS_AI_MODEL`. */
export async function translateWithWorkersAi(
  request: TranslationRequest,
  env: Env,
): Promise<TranslationResponse> {
  const ai = env.AI;
  const model = env.WORKERS_AI_MODEL;
  if (!ai || !model)
    throw new ApiError(
      "TEMPORARILY_UNAVAILABLE",
      "Workers AI is not configured.",
      503,
      true,
    );
  return translateLines(request, {
    name: model,
    label: "Workers AI",
    generate: async ({ system, input, schema }) => {
      let output: unknown;
      try {
        // The model id comes from config, so it cannot be narrowed to the binding's literal model names.
        const run = (
          ai.run as (model: string, inputs: unknown) => Promise<unknown>
        )(model, {
          messages: [
            { role: "system", content: system },
            { role: "user", content: input },
          ],
          response_format: {
            type: "json_schema",
            json_schema: plainSchema(schema),
          },
          temperature: 0.2,
          max_tokens: MAX_OUTPUT_TOKENS,
        });
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeout = new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("Workers AI timed out")),
            CALL_TIMEOUT_MS,
          );
        });
        try {
          output = await Promise.race([run, timeout]);
        } finally {
          clearTimeout(timer);
        }
      } catch {
        throw new ApiError(
          "TEMPORARILY_UNAVAILABLE",
          "Workers AI could not complete this request.",
          503,
          true,
        );
      }
      return outputText(output);
    },
  });
}
