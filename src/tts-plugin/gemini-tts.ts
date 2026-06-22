// SPDX-License-Identifier: Apache-2.0
//
// Custom LiveKit AgentsJS TTS adapter for OpenRouter's Gemini TTS model.
//
// Gemini TTS is not a streaming TTS — each request returns the full audio clip
// for the input text. So this adapter buffers incoming text until flush, then
// makes a single request per segment and emits the resulting PCM as a series
// of 10ms AudioFrames. The final frame of each segment carries `final: true`,
// which the framework uses for interruption and metrics.
import { AudioFrame } from '@livekit/rtc-node';
import { tts } from '@livekit/agents';
import { synthesizeToPcm } from '../narrate/tts.js';
import { SAMPLE_RATE } from '../narrate/audio.js';

const { TTS, SynthesizeStream } = tts;

// 10ms frames — the standard LiveKit chunk size, giving the framework
// fine-grained control for barge-in / interruption.
const FRAME_DURATION_MS = 10;
const FRAME_SAMPLES = Math.round((SAMPLE_RATE * FRAME_DURATION_MS) / 1000); // 240 @ 24kHz

export interface GeminiTTSOptions {
  /** Override the configured voice. */
  voice?: string;
}

/**
 * LiveKit TTS implementation backed by OpenRouter's Gemini TTS model.
 *
 * Reports `streaming: false` so the framework knows we synthesize whole
 * segments per request rather than token-by-token.
 */
export class GeminiTTS extends TTS {
  readonly label = 'GeminiTTS (OpenRouter)';
  private readonly voice?: string;

  constructor(opts: GeminiTTSOptions = {}) {
    super(SAMPLE_RATE, 1, {
      // Gemini TTS via OpenRouter returns whole clips per request; it does not
      // stream audio as tokens arrive.
      streaming: false,
    });
    this.voice = opts.voice;
  }

  override synthesize(): never {
    throw new Error('GeminiTTS.synthesize() is not implemented; use stream() instead.');
  }

  override stream(): GeminiSynthesizeStream {
    return new GeminiSynthesizeStream(this, this.voice);
  }
}

/**
 * Synthesizes buffered text to PCM via Gemini TTS, then emits the PCM as a
 * sequence of fixed-size AudioFrames.
 */
export class GeminiSynthesizeStream extends SynthesizeStream {
  readonly label = 'GeminiSynthesizeStream';
  private readonly voice?: string;

  constructor(tts: GeminiTTS, voice?: string) {
    super(tts);
    this.voice = voice;
  }

  protected override async run(): Promise<void> {
    // The framework pushes text via pushText() (inherited from the base) and
    // signals segment boundaries with flush(). We accumulate text until flush,
    // then synthesize as one request.
    let buffer = '';

    for await (const msg of this.input) {
      if (msg === SynthesizeStream.FLUSH_SENTINEL) {
        const text = buffer.trim();
        buffer = '';
        if (!text) continue;
        const pcm = await synthesizeToPcm(text, this.voice);
        this.emitFrames(pcm);
      } else {
        buffer += msg;
      }
    }

    // Synthesize any trailing text that was never explicitly flushed.
    const trailing = buffer.trim();
    if (trailing) {
      const pcm = await synthesizeToPcm(trailing, this.voice);
      this.emitFrames(pcm);
    }
  }

  /**
   * Slice raw PCM into 10ms AudioFrames and push them downstream.
   * The final frame carries `final: true` so the framework knows the
   * synthesized segment is complete.
   */
  private emitFrames(pcm: Buffer): void {
    const samples = new Int16Array(
      pcm.buffer,
      pcm.byteOffset,
      Math.floor(pcm.byteLength / 2),
    );

    const segmentId = crypto.randomUUID();
    const requestId = crypto.randomUUID();
    const total = samples.length;

    if (total === 0) {
      // Don't hang the framework on empty PCM.
      const frame = new AudioFrame(new Int16Array(0), SAMPLE_RATE, 1, 0);
      this.queue.put({ requestId, segmentId, frame, final: true });
      return;
    }

    let offset = 0;
    while (offset < total) {
      const end = Math.min(offset + FRAME_SAMPLES, total);
      const slice = samples.slice(offset, end);
      const frame = new AudioFrame(slice, SAMPLE_RATE, 1, slice.length);
      const isFinal = end >= total;
      this.queue.put({ requestId, segmentId, frame, final: isFinal });
      offset = end;
    }
  }
}
