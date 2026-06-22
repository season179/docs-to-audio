import { mkdir } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import { readMarkdownFile, narratizeDoc, type Section } from '../shared/doc.js';
import { chunkNarration, type Chunk } from './chunk.js';
import { synthesizeToPcm } from './tts.js';
import {
  writeAudioOutput,
  pcmDurationSeconds,
  type ManifestEntry,
} from './audio.js';

export interface RenderOptions {
  /** Output directory. Defaults to ./output */
  outputDir?: string;
  /** Override the configured Gemini voice. */
  voice?: string;
  /** Skip the narration cache and re-narratize. */
  noCache?: boolean;
}

export interface RenderResult {
  wavPath: string;
  manifestPath: string;
  durationSec: number;
  sectionCount: number;
  chunkCount: number;
}

/**
 * Full Phase A pipeline: markdown file → narratized prose → audio file.
 *
 * Steps:
 *  1. Read & parse the markdown into sections.
 *  2. Narratize each section (cached on disk).
 *  3. Chunk the narration into TTS-safe pieces.
 *  4. Synthesize each chunk to PCM, concatenate.
 *  5. Write a single .wav and a section-timestamp manifest.
 */
export async function renderDocument(
  markdownPath: string,
  opts: RenderOptions = {},
): Promise<RenderResult> {
  const absPath = resolve(markdownPath);
  const baseName = basename(absPath, extname(absPath));
  const outputDir = resolve(opts.outputDir ?? './output');
  await mkdir(outputDir, { recursive: true });

  console.log(`\n=== Rendering ${absPath} ===`);

  // 1. Read & parse.
  const markdown = await readMarkdownFile(absPath);

  // 2. Narratize (with disk cache).
  console.log('\n[1/3] Narratizing sections…');
  const sections: Section[] = await narratizeDoc(absPath, markdown, outputDir, {
    noCache: opts.noCache,
  });

  // 3. Chunk.
  console.log('\n[2/3] Chunking narration for TTS…');
  const allChunks: Chunk[] = [];
  for (const section of sections) {
    const prose = section.narration ?? '';
    if (!prose.trim()) continue;
    const chunks = chunkNarration(prose, section.index, allChunks.length);
    allChunks.push(...chunks);
  }
  console.log(`  produced ${allChunks.length} chunk(s) across ${sections.length} section(s)`);

  // 4. Synthesize.
  console.log('\n[3/3] Synthesizing audio…');
  const pcmChunks: Buffer[] = [];
  // Bytes of synthesized audio written so far (monotonic across all sections).
  let runningBytes = 0;
  // Byte range [start, end) of each section's audio. Sections that produce no
  // audio are absent from this map.
  const sectionRanges = new Map<number, { start: number; end: number }>();
  let currentRange: { sectionIndex: number; start: number } | null = null;

  const closeCurrentRange = (endBytes: number) => {
    if (currentRange) {
      sectionRanges.set(currentRange.sectionIndex, {
        start: currentRange.start,
        end: endBytes,
      });
      currentRange = null;
    }
  };

  for (let i = 0; i < allChunks.length; i++) {
    const chunk = allChunks[i];
    process.stdout.write(`  chunk ${i + 1}/${allChunks.length} (${chunk.text.length} chars)… `);

    // Open a new range when entering a section.
    if (!currentRange || currentRange.sectionIndex !== chunk.sectionIndex) {
      closeCurrentRange(runningBytes);
      currentRange = { sectionIndex: chunk.sectionIndex, start: runningBytes };
    }

    const pcm = await synthesizeToPcm(chunk.text);
    pcmChunks.push(pcm);
    runningBytes += pcm.length;
    process.stdout.write(`${pcmDurationSeconds(pcm.length).toFixed(1)}s\n`);
  }
  closeCurrentRange(runningBytes);

  // 5. Build the manifest. Emit an entry for EVERY section so listeners can
  // navigate. Sections that produced audio get their true [start, end] range;
  // sections with no audio get a zero-duration entry at the position where they
  // would have been (the start of the next section that has audio, or the end).
  const manifest: ManifestEntry[] = sections.map((section) => {
    const range = sectionRanges.get(section.index);
    const startBytes = range?.start ?? runningBytes;
    const endBytes = range?.end ?? startBytes;
    return {
      index: section.index,
      title: section.title,
      startSec: Number(pcmDurationSeconds(startBytes).toFixed(2)),
      endSec: Number(pcmDurationSeconds(endBytes).toFixed(2)),
    };
  });

  const wavPath = join(outputDir, `${baseName}.wav`);
  const manifestPath = join(outputDir, `${baseName}.manifest.json`);
  const { durationSec } = await writeAudioOutput(wavPath, pcmChunks, manifestPath, manifest);

  console.log(`\n=== Done ===`);
  console.log(`  audio:     ${wavPath}`);
  console.log(`  manifest:  ${manifestPath}`);
  console.log(`  duration:  ${durationSec.toFixed(1)}s`);

  return {
    wavPath,
    manifestPath,
    durationSec,
    sectionCount: sections.length,
    chunkCount: allChunks.length,
  };
}
