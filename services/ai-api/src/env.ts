export interface Env {
  GEMINI_API_KEY: string;
  SESSION_SIGNING_SECRET: string;
  TURNSTILE_SECRET_KEY: string;
  TURNSTILE_EXPECTED_ACTION: string;
  GEMINI_MODEL: string;
  GEMINI_TRANSLATION_MODELS?: string;
  WORKERS_AI_MODEL?: string;
  AI?: Ai;
  ALLOWED_ORIGINS: string;
  TURNSTILE_HOSTNAMES: string;
  AI_TRANSLATION_ENABLED: string;
  AI_OCR_ENABLED: string;
  AI_DAILY_UNITS_GLOBAL?: string;
  AI_DB: D1Database;
  AI_RATE_LIMITER: RateLimit;
  AI_ANALYTICS?: AnalyticsEngineDataset;
}
