import { z } from 'zod';

const ConfigSchema = z.object({
  // Brain — Z.ai GLM-5.2 (OpenAI-compatible)
  zaiApiKey: z.string().min(1, 'ZAI_API_KEY is required'),
  zaiBaseUrl: z.string().url().default('https://api.z.ai/api/paas/v4'),
  zaiModel: z.string().default('glm-5.2'),

  // Voice — OpenRouter Gemini TTS
  openrouterApiKey: z.string().min(1, 'OPENROUTER_API_KEY is required'),
  openrouterBaseUrl: z.string().url().default('https://openrouter.ai/api/v1'),
  geminiTtsModel: z
    .string()
    .default('google/gemini-3.1-flash-tts-preview'),
  geminiTtsVoice: z.string().default('Sulafat'),

  // Ears — Cartesia STT (Phase B)
  cartesiaApiKey: z.string().optional(),

  // LiveKit (Phase B)
  livekitUrl: z.string().optional(),
  livekitApiKey: z.string().optional(),
  livekitApiSecret: z.string().optional(),
});

export type Config = z.infer<typeof ConfigSchema>;

let cached: Config | null = null;

/**
 * Load and validate configuration from the environment.
 * Validated once, cached for subsequent calls.
 */
export function loadConfig(): Config {
  if (cached) return cached;

  const parsed = ConfigSchema.safeParse({
    zaiApiKey: process.env.ZAI_API_KEY,
    zaiBaseUrl: process.env.ZAI_BASE_URL,
    zaiModel: process.env.ZAI_MODEL,
    openrouterApiKey: process.env.OPENROUTER_API_KEY,
    openrouterBaseUrl: process.env.OPENROUTER_BASE_URL,
    geminiTtsModel: process.env.GEMINI_TTS_MODEL,
    geminiTtsVoice: process.env.GEMINI_TTS_VOICE,
    cartesiaApiKey: process.env.CARTESIA_API_KEY,
    livekitUrl: process.env.LIVEKIT_URL,
    livekitApiKey: process.env.LIVEKIT_API_KEY,
    livekitApiSecret: process.env.LIVEKIT_API_SECRET,
  });

  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Configuration error:\n${issues}`);
  }

  cached = parsed.data;
  return cached;
}

/**
 * Hard limit on the number of characters handed to the TTS model in a single
 * request. The Gemini TTS model accepts up to ~8K tokens upstream; we stay well
 * under that with a conservative char budget split on sentence boundaries.
 */
export const TTS_MAX_CHARS_PER_CHUNK = 6000;
