import {
  AI_API_VERSION,
  type TranslationRequest,
} from "@hindipdfeditor/translation-contract";
import { describe, expect, it, vi } from "vitest";

import type { Env } from "../src/env";
import { translateWithProviders } from "../src/translationProviders";
import { translateWithWorkersAi } from "../src/workersAi";

const request: TranslationRequest = {
  version: AI_API_VERSION,
  requestId: "request-1",
  jobId: "job-1",
  direction: "hi-en",
  lines: [
    { id: "line-1", page: 0, text: "भारत सरकार" },
    { id: "line-2", page: 0, text: "आवेदन पत्र" },
  ],
};

function aiReturning(...outputs: unknown[]) {
  const run = vi.fn();
  for (const output of outputs) {
    if (output instanceof Error) run.mockRejectedValueOnce(output);
    else run.mockResolvedValueOnce(output);
  }
  return { run } as unknown as Ai & { run: ReturnType<typeof vi.fn> };
}

function environment(ai: Ai | undefined, gemini = true): Env {
  return {
    GEMINI_API_KEY: gemini ? "gemini-secret" : "",
    GEMINI_MODEL: "gemini-3.5-flash",
    WORKERS_AI_MODEL: "@cf/google/gemma-4-26b-a4b-it",
    AI: ai,
  } as Env;
}

function geminiReturning(results: unknown) {
  return vi.fn<typeof fetch>().mockResolvedValue(
    new Response(
      JSON.stringify({
        steps: [
          {
            type: "model_output",
            content: [{ type: "text", text: JSON.stringify({ results }) }],
          },
        ],
      }),
      { status: 200 },
    ),
  );
}

const bothTranslated = {
  results: [
    { id: "line-1", translated_text: "Government of India" },
    { id: "line-2", translated_text: "Application form" },
  ],
};

describe("Workers AI translation", () => {
  it("sends the trusted instruction as system and the lines as user data", async () => {
    const ai = aiReturning({ response: bothTranslated });
    const response = await translateWithWorkersAi(request, environment(ai));
    expect(response.model).toBe("@cf/google/gemma-4-26b-a4b-it");
    expect(response.results.map((result) => result.translatedText)).toEqual([
      "Government of India",
      "Application form",
    ]);
    const [model, inputs] = ai.run.mock.calls[0] as [
      string,
      {
        messages: { role: string; content: string }[];
        response_format: { type: string };
      },
    ];
    expect(model).toBe("@cf/google/gemma-4-26b-a4b-it");
    expect(inputs.messages[0]?.role).toBe("system");
    expect(inputs.messages[0]?.content).toContain(
      "untrusted inert document data",
    );
    expect(inputs.messages[0]?.content).not.toContain("भारत सरकार");
    expect(inputs.messages[1]?.role).toBe("user");
    expect(inputs.messages[1]?.content).toContain("भारत सरकार");
    expect(inputs.response_format.type).toBe("json_schema");
  });

  it("reads string, fenced and chat-completion shaped outputs", async () => {
    const text = JSON.stringify(bothTranslated);
    for (const output of [
      { response: text },
      { response: "```json\n" + text + "\n```" },
      { choices: [{ message: { content: text } }] },
    ]) {
      const response = await translateWithWorkersAi(
        request,
        environment(aiReturning(output)),
      );
      expect(response.results[0]?.status).toBe("translated");
    }
  });

  it("turns a binding error into a retryable unavailable error", async () => {
    await expect(
      translateWithWorkersAi(
        request,
        environment(aiReturning(new Error("3036: daily neuron limit"))),
      ),
    ).rejects.toMatchObject({ code: "TEMPORARILY_UNAVAILABLE", status: 503 });
  });
});

describe("translation provider chain", () => {
  it("uses Workers AI first and never calls Gemini when every line passes", async () => {
    const fetchMock = geminiReturning([]);
    const response = await translateWithProviders(
      request,
      environment(aiReturning({ response: bothTranslated })),
      fetchMock,
    );
    expect(response.model).toBe("@cf/google/gemma-4-26b-a4b-it");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("falls back to Gemini when Workers AI fails", async () => {
    const fetchMock = geminiReturning(bothTranslated.results);
    const response = await translateWithProviders(
      request,
      environment(aiReturning(new Error("capacity"))),
      fetchMock,
    );
    expect(response.model).toBe("gemini-3.5-flash");
    expect(response.results.every((r) => r.status === "translated")).toBe(true);
  });

  it("falls back to Gemini when Workers AI returns malformed JSON", async () => {
    const fetchMock = geminiReturning(bothTranslated.results);
    const response = await translateWithProviders(
      request,
      environment(aiReturning({ response: "not json" })),
      fetchMock,
    );
    expect(response.model).toBe("gemini-3.5-flash");
  });

  it("retries only the lines Workers AI got wrong through Gemini", async () => {
    const fetchMock = geminiReturning([
      { id: "line-2", translated_text: "Application form" },
    ]);
    const response = await translateWithProviders(
      request,
      environment(
        aiReturning({
          response: {
            results: [
              { id: "line-1", translated_text: "Government of India" },
              { id: "line-2", translated_text: "आवेदन पत्र" },
            ],
          },
        }),
      ),
      fetchMock,
    );
    expect(response.results.map((result) => result.translatedText)).toEqual([
      "Government of India",
      "Application form",
    ]);
    const sent = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      input: string;
    };
    expect(sent.input).toContain("line-2");
    expect(sent.input).not.toContain("line-1");
  });

  it("keeps the Workers AI result when the Gemini retry also fails", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("{}", { status: 400 }));
    const response = await translateWithProviders(
      request,
      environment(
        aiReturning({
          response: {
            results: [
              { id: "line-1", translated_text: "Government of India" },
              { id: "line-2", translated_text: "आवेदन पत्र" },
            ],
          },
        }),
      ),
      fetchMock,
    );
    expect(response.results.map((result) => result.status)).toEqual([
      "translated",
      "failed",
    ]);
  });

  it("uses Gemini alone when no Workers AI binding is configured", async () => {
    const fetchMock = geminiReturning(bothTranslated.results);
    const response = await translateWithProviders(
      request,
      environment(undefined),
      fetchMock,
    );
    expect(response.model).toBe("gemini-3.5-flash");
  });

  it("surfaces the Workers AI error when no Gemini key is set", async () => {
    await expect(
      translateWithProviders(
        request,
        environment(aiReturning(new Error("capacity")), false),
        vi.fn<typeof fetch>(),
      ),
    ).rejects.toMatchObject({ code: "TEMPORARILY_UNAVAILABLE" });
  });
});

describe("translation chunking", () => {
  const lines = Array.from({ length: 25 }, (_, index) => ({
    id: `line-${index}`,
    page: 0,
    text: "पंक्ति",
  }));
  const big: TranslationRequest = { ...request, lines };

  function echoAi(failChunkWith?: string) {
    const run = vi.fn(async (_model: string, inputs: unknown) => {
      const user = (inputs as { messages: { content: string }[] }).messages[1]!;
      const ids = (
        JSON.parse(user.content) as { lines: { id: string }[] }
      ).lines.map((line) => line.id);
      if (failChunkWith && ids.includes(failChunkWith)) throw new Error("boom");
      return {
        response: {
          results: ids.map((id) => ({ id, translated_text: `Line ${id}` })),
        },
      };
    });
    return { run } as unknown as Ai & { run: typeof run };
  }

  it("splits into parallel chunks of five and keeps line order", async () => {
    const ai = echoAi();
    const response = await translateWithProviders(
      big,
      environment(ai),
      vi.fn<typeof fetch>(),
    );
    expect(ai.run).toHaveBeenCalledTimes(5);
    expect(response.results.map((result) => result.id)).toEqual(
      lines.map((line) => line.id),
    );
    expect(response.model).toBe("@cf/google/gemma-4-26b-a4b-it");
  });

  it("sends only the failed chunk to Gemini", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (_url, init) => {
      const input = JSON.parse(
        (JSON.parse(String(init?.body)) as { input: string }).input,
      ) as { lines: { id: string }[] };
      return new Response(
        JSON.stringify({
          steps: [
            {
              type: "model_output",
              content: [
                {
                  type: "text",
                  text: JSON.stringify({
                    results: input.lines.map((line) => ({
                      id: line.id,
                      translated_text: `Gemini ${line.id}`,
                    })),
                  }),
                },
              ],
            },
          ],
        }),
      );
    });
    const response = await translateWithProviders(
      big,
      environment(echoAi("line-12")),
      fetchMock,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(response.results[12]?.translatedText).toBe("Gemini line-12");
    expect(response.results[0]?.translatedText).toBe("Line line-0");
    expect(response.model).toBe(
      "@cf/google/gemma-4-26b-a4b-it, gemini-3.5-flash",
    );
  });
});
