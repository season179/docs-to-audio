import { TTS_MAX_CHARS_PER_CHUNK } from '../shared/config.js';

/**
 * A piece of narratized prose sized to fit within a single TTS request.
 */
export interface Chunk {
  /** 0-based index across the whole narration. */
  index: number;
  /** 0-based index of the parent section. */
  sectionIndex: number;
  /** Prose text to synthesize. */
  text: string;
}

/**
 * Split narratized prose into TTS-safe chunks.
 *
 * Gemini TTS accepts roughly 8K tokens of input per request. We stay well under
 * that with a conservative character budget (default 6000) and split on sentence
 * boundaries so the model doesn't cut a sentence in half.
 *
 * Algorithm:
 *  1. Split the prose into sentences (period/exclamation/question mark followed
 *     by whitespace, or newlines).
 *  2. Greedily accumulate sentences into chunks under the char budget.
 *  3. If a single sentence exceeds the budget (rare, but possible with long
 *     code summaries), hard-split it on commas, then on word boundaries as a
 *     last resort.
 */
export function chunkNarration(
  prose: string,
  sectionIndex: number,
  startIndex = 0,
  maxChars = TTS_MAX_CHARS_PER_CHUNK,
): Chunk[] {
  const sentences = splitSentences(prose);
  const chunks: Chunk[] = [];
  let buffer = '';
  let chunkIndex = startIndex;

  const pushBuffer = () => {
    const trimmed = buffer.trim();
    if (trimmed) {
      chunks.push({ index: chunkIndex++, sectionIndex, text: trimmed });
    }
    buffer = '';
  };

  for (const sentence of sentences) {
    if (sentence.length > maxChars) {
      // Sentence is too long on its own — hard-split it.
      pushBuffer();
      for (const piece of hardSplit(sentence, maxChars)) {
        chunks.push({ index: chunkIndex++, sectionIndex, text: piece.trim() });
      }
      continue;
    }

    // Would adding this sentence (plus a joining space) overflow?
    const candidate = buffer ? `${buffer} ${sentence}` : sentence;
    if (candidate.length > maxChars) {
      pushBuffer();
      buffer = sentence;
    } else {
      buffer = candidate;
    }
  }
  pushBuffer();

  return chunks;
}

/**
 * Split prose into sentences. Keeps the terminal punctuation.
 */
function splitSentences(text: string): string[] {
  // Match sentence-ending punctuation followed by whitespace, OR a newline.
  // Keeps abbreviations reasonably intact by requiring the trailing whitespace.
  const parts = text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length ? parts : [text.trim()];
}

/**
 * Hard-split an oversized sentence. Tries commas first, then falls back to
 * word boundaries. Each returned piece is ≤ maxChars.
 */
function hardSplit(sentence: string, maxChars: number): string[] {
  // Split keeping the comma with the fragment that precedes it, then re-insert
  // a single comma + space when joining. Trailing commas are stripped so we
  // don't double them up.
  const byComma = sentence
    .split(/(?<=,)\s+/)
    .map((s) => s.replace(/,$/, '').trim())
    .filter(Boolean);

  const pieces: string[] = [];
  let buf = '';
  for (const part of byComma) {
    const candidate = buf ? `${buf}, ${part}` : part;
    if (candidate.length > maxChars) {
      if (buf) pieces.push(buf);
      if (part.length > maxChars) {
        // Still too long — split on words.
        pieces.push(...splitWords(part, maxChars));
        buf = '';
      } else {
        buf = part;
      }
    } else {
      buf = candidate;
    }
  }
  if (buf) pieces.push(buf);
  return pieces;
}

function splitWords(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/);
  const pieces: string[] = [];
  let buf = '';
  for (const word of words) {
    const candidate = buf ? `${buf} ${word}` : word;
    if (candidate.length > maxChars) {
      if (buf) pieces.push(buf);
      // If a single word is longer than maxChars, hard-break it.
      buf = word.length > maxChars ? word.slice(0, maxChars) : word;
    } else {
      buf = candidate;
    }
  }
  if (buf) pieces.push(buf);
  return pieces;
}
