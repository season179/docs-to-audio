import OpenAI from 'openai';
import { loadConfig } from './config.js';
import { narrateSystemPrompt } from './prompts/narrate.js';

let client: OpenAI | null = null;

/**
 * OpenAI-compatible client pointed at Z.ai's GLM-5.2 endpoint.
 *
 * Used for the offline narratization step (Phase A) and the live conversation
 * brain (Phase B). The same model serves both.
 */
export function getLlmClient(): OpenAI {
  if (client) return client;
  const cfg = loadConfig();
  client = new OpenAI({
    apiKey: cfg.zaiApiKey,
    baseURL: cfg.zaiBaseUrl,
  });
  return client;
}

/** Max time for a single narratization call before we give up. */
const NARRATIZE_TIMEOUT_MS = 90_000;

/**
 * Convert a chunk of markdown into spoken-word prose.
 *
 * This is the core of the product: tables become descriptions, code blocks
 * become summaries, lists become sentences. The prompt in `prompts/narrate.ts`
 * is the part to iterate on.
 *
 * Returns plain, narration-ready text (no markdown). Aborts after
 * NARRATIZE_TIMEOUT_MS so a hung request doesn't stall the whole render.
 */
export async function narratize(sectionMarkdown: string): Promise<string> {
  const cfg = loadConfig();
  const openai = getLlmClient();

  const completion = await openai.chat.completions.create(
    {
      model: cfg.zaiModel,
      temperature: 0.4,
      messages: [
        { role: 'system', content: narrateSystemPrompt() },
        { role: 'user', content: sectionMarkdown },
      ],
    },
    { signal: abortAfter(NARRATIZE_TIMEOUT_MS, 'narratize') },
  );

  const text = completion.choices[0]?.message?.content?.trim();
  if (!text) {
    throw new Error('LLM returned no narration text');
  }
  return text;
}

/**
 * Create an AbortSignal that fires after `ms`, returning it alongside a way
 * to clear the timer. Throws a TimeoutError via the signal if it fires.
 */
function abortAfter(ms: number, label: string): AbortSignal {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error(`${label} timed out after ${ms}ms`));
  }, ms);
  // Don't keep the process alive just for this timer.
  if (typeof timer === 'object' && 'unref' in timer) timer.unref();
  return controller.signal;
}
