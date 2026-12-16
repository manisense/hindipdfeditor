import type {
  TranslationRequest,
  TranslationResponse,
} from "@hindipdfeditor/translation-contract";

import type { Env } from "./env";
import { asApiError } from "./errors";
import { translateWithGemini } from "./gemini";
import { translateWithWorkersAi, workersAiConfigured } from "./workersAi";

// Workers AI writes ~25 tokens/s; 10 lines per call keeps each call near 10 s,
// well inside the apps' 35 s request timeout, when chunks run in parallel.
const WORKERS_AI_CHUNK_LINES = 10;

/**
 * Workers AI first; Gemini (when its key is set) takes over a chunk if Workers AI
 * fails on it, and retries only the lines whose Workers AI translation failed
 * validation. Logs carry error codes only, never document text.
 */
export async function translateWithProviders(
  request: TranslationRequest,
  env: Env,
  fetchImpl: typeof fetch,
): Promise<TranslationResponse> {
  if (!workersAiConfigured(env))
    return translateWithGemini(request, env, fetchImpl);
  const chunks: TranslationRequest[] = [];
  for (
    let start = 0;
    start < request.lines.length;
    start += WORKERS_AI_CHUNK_LINES
  )
    chunks.push({
      ...request,
      lines: request.lines.slice(start, start + WORKERS_AI_CHUNK_LINES),
    });
  const responses = await Promise.all(
    chunks.map((chunk) => translateChunk(chunk, env, fetchImpl)),
  );
  return {
    ...responses[0]!,
    model: [...new Set(responses.map((response) => response.model))].join(", "),
    results: responses.flatMap((response) => response.results),
  };
}

async function translateChunk(
  request: TranslationRequest,
  env: Env,
  fetchImpl: typeof fetch,
): Promise<TranslationResponse> {
  const geminiConfigured = Boolean(env.GEMINI_API_KEY);
  let primary: TranslationResponse;
  try {
    primary = await translateWithWorkersAi(request, env);
  } catch (error) {
    if (!geminiConfigured) throw error;
    console.warn("workers-ai translate fallback", asApiError(error).code);
    return translateWithGemini(request, env, fetchImpl);
  }

  const failedIds = new Set(
    primary.results
      .filter((result) => result.status === "failed")
      .map((result) => result.id),
  );
  if (failedIds.size === 0 || !geminiConfigured) return primary;

  try {
    const retry = await translateWithGemini(
      {
        ...request,
        lines: request.lines.filter((line) => failedIds.has(line.id)),
      },
      env,
      fetchImpl,
    );
    const retried = new Map(retry.results.map((result) => [result.id, result]));
    return {
      ...primary,
      results: primary.results.map((result) => {
        const second = retried.get(result.id);
        return second?.status === "translated" ? second : result;
      }),
    };
  } catch (error) {
    console.warn("gemini line retry failed", asApiError(error).code);
    return primary;
  }
}
