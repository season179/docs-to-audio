import { writeFile } from 'node:fs/promises';

/**
 * Sample rate of the Gemini TTS upstream output (24 kHz).
 * 16-bit, mono.
 */
export const SAMPLE_RATE = 24000;
export const BITS_PER_SAMPLE = 16;
export const CHANNELS = 1;

/**
 * Build a WAV file header for a given PCM byte length.
 */
export function buildWavHeader(pcmByteLength: number): Buffer {
  const byteRate = (SAMPLE_RATE * CHANNELS * BITS_PER_SAMPLE) / 8;
  const blockAlign = (CHANNELS * BITS_PER_SAMPLE) / 8;
  const header = Buffer.alloc(44);

  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + pcmByteLength, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16); // PCM fmt chunk size
  header.writeUInt16LE(1, 20); // PCM format code
  header.writeUInt16LE(CHANNELS, 22);
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(BITS_PER_SAMPLE, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(pcmByteLength, 40);

  return header;
}

/**
 * Concatenate an array of PCM buffers and prepend a WAV header.
 */
export function buildWavFile(pcmChunks: Buffer[]): Buffer {
  const pcm = Buffer.concat(pcmChunks);
  return Buffer.concat([buildWavHeader(pcm.length), pcm]);
}

/**
 * Duration (in seconds) of a PCM buffer at the configured sample rate.
 */
export function pcmDurationSeconds(pcmByteLength: number): number {
  const bytesPerSample = (BITS_PER_SAMPLE * CHANNELS) / 8;
  return pcmByteLength / bytesPerSample / SAMPLE_RATE;
}

/**
 * Entry in the section navigation manifest.
 */
export interface ManifestEntry {
  /** 0-based section index. */
  index: number;
  /** Section title. */
  title: string;
  /** Start time within the full audio, in seconds. */
  startSec: number;
  /** End time within the full audio, in seconds. */
  endSec: number;
}

/**
 * Write the audio file (WAV) and a JSON manifest of section timestamps.
 */
export async function writeAudioOutput(
  wavPath: string,
  pcmChunks: Buffer[],
  manifestPath: string,
  manifest: ManifestEntry[],
): Promise<{ wavPath: string; manifestPath: string; durationSec: number }> {
  const wav = buildWavFile(pcmChunks);
  await writeFile(wavPath, wav);
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
  return { wavPath, manifestPath, durationSec: pcmDurationSeconds(wav.length - 44) };
}
