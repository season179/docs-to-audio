import { voice, type JobContext } from '@livekit/agents';
import { LLM } from '@livekit/agents-plugin-openai';
import { STT as CartesiaSTT } from '@livekit/agents-plugin-cartesia';
import { loadConfig } from '../shared/config.js';
import { GeminiTTS } from '../tts-plugin/gemini-tts.js';
import type { Section } from '../shared/doc.js';
import { buildConverseSystemPrompt } from './prompts/converse.js';

const { AgentSession, Agent } = voice;

/**
 * Build and start the voice agent session wired around the loaded document.
 *
 * Pipeline:
 *   Cartesia STT (ears) → GLM-5.2 via Z.ai (brain) → GeminiTTS (voice)
 *
 * Silero VAD is bundled into AgentSession by default in v2, so we don't pass
 * an explicit vad= here.
 */
export async function startDocumentSession(
  ctx: JobContext,
  sections: Section[],
): Promise<InstanceType<typeof AgentSession>> {
  const cfg = loadConfig();

  // Phase B needs the STT key on top of the LLM/TTS keys Phase A already
  // required. Fail fast with a clear message rather than a confusing error
  // from inside the Cartesia plugin.
  if (!cfg.cartesiaApiKey) {
    throw new Error(
      'CARTESIA_API_KEY is required for Talk mode (the agent needs ears). Set it in .env.',
    );
  }

  const stt = new CartesiaSTT({
    apiKey: cfg.cartesiaApiKey,
  });

  const llm = new LLM({
    model: cfg.zaiModel,
    baseURL: cfg.zaiBaseUrl,
    apiKey: cfg.zaiApiKey,
  });

  const tts = new GeminiTTS({ voice: cfg.geminiTtsVoice });

  const session = new AgentSession({
    stt,
    llm,
    tts,
    // vad omitted → AgentSession uses the bundled silero VAD by default.
  });

  // Wire the conversation brain to the document context.
  const agent = new Agent({
    instructions: buildConverseSystemPrompt(sections),
  });

  await ctx.connect();
  session.start({ agent, room: ctx.room });

  return session;
}
