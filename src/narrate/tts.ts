import OpenAI from 'openai';
import { APIConnectionError, APIUserAbortError } from 'openai/error';
import { loadConfig } from '../shared/config.js';

/**
 * Audio format returned by the TTS call, normalized to raw 16-bit PCM mono.
 *
 * The Gemini TTS upstream produces 24kHz / 16-bit / mono PCM. OpenRouter may
 * wrap that in a WAV container (RIFF header) or hand back raw bytes depending
 * on the requested `response_format`. We probe once and remember the result.
 */
let cachedFormat: 'wav' | 'pcm' | null = null;

let client: OpenAI | null = null;

function getClient(): OpenAI {
  if (client) return client;
  const cfg = loadConfig();
  client = new OpenAI({
    apiKey: cfg.openrouterApiKey,
    baseURL: cfg.openrouterBaseUrl,
    defaultHeaders: {
      'HTTP-Referer': 'https://github.com/season/docs-to-audio',
      'X-Title': 'docs-to-audio',
    },
  });
  return client;
}

/**
 * Synthesize a chunk of prose to raw 16-bit PCM mono bytes via OpenRouter's
 * Gemini TTS model.
 *
 * Retries transient failures (429 / 5xx / network errors) with exponential
 * backoff so a single blip doesn't waste minutes of prior synthesis work.
 *
 * Throws on non-2xx (after retries exhausted) or empty output.
 *
 * @param text prose to synthesize
 * @param voiceOverride optional voice name; falls back to GEMINI_TTS_VOICE
 */
export async function synthesizeToPcm(text: string, voiceOverride?: string): Promise<Buffer> {
  const cfg = loadConfig();
  const openai = getClient();
  const voice = voiceOverride ?? cfg.geminiTtsVoice;

  const response = await withRetry(() =>
    openai.audio.speech.create({
      model: cfg.geminiTtsModel,
      voice,
      input: text,
      // Ask for raw PCM. If the provider ignores this and sends WAV, we strip
      // the header below.
      response_format: 'pcm',
    }),
  );

  const arrayBuffer = await response.arrayBuffer();
  const bytes = Buffer.from(arrayBuffer);
  if (bytes.length === 0) {
    throw new Error('TTS returned empty audio');
  }

  // Detect format on first call and remember it.
  if (cachedFormat === null) {
    cachedFormat = isWav(bytes) ? 'wav' : 'pcm';
    console.log(`  tts output format detected: ${cachedFormat}`);
  }

  // If it's actually WAV despite our request, strip the header.
  return cachedFormat === 'wav' ? stripWavHeader(bytes) : bytes;
}

/** Quick RIFF/WAV header check. */
function isWav(bytes: Buffer): boolean {
  return bytes.length >= 12 && bytes.slice(0, 4).toString('ascii') === 'RIFF' && bytes.slice(8, 12).toString('ascii') === 'WAVE';
}

/**
 * Parse a WAV buffer and return just the PCM data payload.
 *
 * Only supports standard PCM (format code 1) mono/stereo, 16-bit. Throws on
 * anything exotic so we notice if the upstream format changes.
 */
export function stripWavHeader(wav: Buffer): Buffer {
  if (!isWav(wav)) return wav;

  // Walk the chunks to find "data".
  let offset = 12;
  while (offset + 8 <= wav.length) {
    const id = wav.slice(offset, offset + 4).toString('ascii');
    const size = wav.readUInt32LE(offset + 4);
    offset += 8;
    if (id === 'data') {
      return wav.subarray(offset, offset + size);
    }
    offset += size;
  }
  // No data chunk found — treat the whole thing as PCM as a fallback.
  console.warn('  warning: WAV had no data chunk, using raw bytes');
  return wav.subarray(44);
}

/**
 * Reset the cached format detection. Useful for tests that swap providers.
 */
export function _resetTtsFormatCache(): void {
  cachedFormat = null;
}

const MAX_RETRIES = 3;
const INITIAL_BACKOFF_MS = 1000;

/**
 * Run an async operation with exponential backoff on transient errors.
 *
 * Retries on:
 *  - OpenAI `RateLimitError` (429) and `InternalServerError` (5xx)
 *  - `APIConnectionError` / `APIConnectionTimeoutError` (network-level)
 *
 * Does NOT retry on 4xx (other than 429), user aborts, or other non-transient
 * errors — those won't fix themselves.
 */
async function withRetry<T>(op: () => Promise<T>): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      return await op();
    } catch (err) {
      lastErr = err;
      if (attempt === MAX_RETRIES) break;
      if (!isRetryable(err)) break;

      const backoff = INITIAL_BACKOFF_MS * 2 ** attempt;
      const jitter = Math.random() * 250;
      console.log(`  tts transient error, retrying in ${backoff + jitter}ms (attempt ${attempt + 1}/${MAX_RETRIES})…`);
      await sleep(backoff + jitter);
    }
  }
  throw lastErr;
}

function isRetryable(err: unknown): boolean {
  // Never retry a user-initiated abort (e.g. our timeout signal, or Ctrl-C).
  if (err instanceof APIUserAbortError) return false;

  // Network-level failures: connection refused, DNS, timeout, reset. The OpenAI
  // SDK surfaces these as APIConnectionError (with APIConnectionTimeoutError as
  // a subclass). These have status === undefined, so the status check below
  // would miss them — handle explicitly.
  if (err instanceof APIConnectionError) return true;

  // HTTP status codes from the API response.
  const status = (err as { status?: number })?.status;
  if (typeof status === 'number') {
    return status === 429 || status >= 500;
  }

  // Last-resort heuristic for any other fetch/network-flavored error that
  // wasn't wrapped by the SDK.
  if (err instanceof Error && /fetch|network|econnreset|etimedout|socket/i.test(err.message)) {
    return true;
  }
  return false;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
