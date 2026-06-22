// Verify the manifest range-tracking logic in isolation, since it's been buggy
// twice. We replicate the exact algorithm from render.ts and assert correct
// [start, end] ranges for various section/chunk layouts.

interface Range {
  start: number;
  end: number;
}

/**
 * Replicates the section-range tracking from render.ts's synthesis loop.
 * `chunks` is an array of { sectionIndex, bytes } in processing order.
 * `sectionIndices` is the full ordered list of section indices (including
 * those that produce no audio).
 */
function computeManifestRanges(
  chunks: Array<{ sectionIndex: number; bytes: number }>,
  sectionIndices: number[],
): Map<number, Range> {
  let runningBytes = 0;
  const sectionRanges = new Map<number, Range>();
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

  for (const chunk of chunks) {
    if (!currentRange || currentRange.sectionIndex !== chunk.sectionIndex) {
      closeCurrentRange(runningBytes);
      currentRange = { sectionIndex: chunk.sectionIndex, start: runningBytes };
    }
    runningBytes += chunk.bytes;
  }
  closeCurrentRange(runningBytes);

  // For sections without audio, fall back to zero-duration at the next
  // section's start (or end). This mirrors render.ts's fallback.
  const result = new Map<number, Range>();
  for (const idx of sectionIndices) {
    const range = sectionRanges.get(idx);
    result.set(idx, range ?? { start: runningBytes, end: runningBytes });
  }
  return result;
}

import { strict as assert } from 'node:assert';

// Case 1: three sections, each with one chunk of 100 bytes.
{
  const ranges = computeManifestRanges(
    [
      { sectionIndex: 0, bytes: 100 },
      { sectionIndex: 1, bytes: 100 },
      { sectionIndex: 2, bytes: 100 },
    ],
    [0, 1, 2],
  );
  assert.deepEqual(ranges.get(0), { start: 0, end: 100 }, 'section 0 range');
  assert.deepEqual(ranges.get(1), { start: 100, end: 200 }, 'section 1 range');
  assert.deepEqual(ranges.get(2), { start: 200, end: 300 }, 'section 2 range');
}

// Case 2: section with multiple chunks.
{
  const ranges = computeManifestRanges(
    [
      { sectionIndex: 0, bytes: 50 },
      { sectionIndex: 0, bytes: 50 },
      { sectionIndex: 1, bytes: 100 },
    ],
    [0, 1],
  );
  assert.deepEqual(ranges.get(0), { start: 0, end: 100 }, 'multi-chunk section 0');
  assert.deepEqual(ranges.get(1), { start: 100, end: 200 }, 'section 1');
}

// Case 3: a section with NO audio (skipped) in the middle.
{
  const ranges = computeManifestRanges(
    [
      { sectionIndex: 0, bytes: 100 },
      { sectionIndex: 2, bytes: 100 },
    ],
    [0, 1, 2],
  );
  assert.deepEqual(ranges.get(0), { start: 0, end: 100 }, 'section 0 with audio');
  // Section 1 had no audio → zero-duration at end (200).
  assert.deepEqual(ranges.get(1), { start: 200, end: 200 }, 'section 1 empty');
  assert.deepEqual(ranges.get(2), { start: 100, end: 200 }, 'section 2 with audio');
}

// Case 4: single section.
{
  const ranges = computeManifestRanges([{ sectionIndex: 0, bytes: 500 }], [0]);
  assert.deepEqual(ranges.get(0), { start: 0, end: 500 });
}

// Case 5: no chunks at all (empty narration everywhere).
{
  const ranges = computeManifestRanges([], [0, 1, 2]);
  assert.deepEqual(ranges.get(0), { start: 0, end: 0 });
  assert.deepEqual(ranges.get(1), { start: 0, end: 0 });
  assert.deepEqual(ranges.get(2), { start: 0, end: 0 });
}

console.log('All manifest range assertions passed.');
