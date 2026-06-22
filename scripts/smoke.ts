// Runtime smoke test for the markdown parser and chunker (no API keys needed).
import { readFile } from 'node:fs/promises';
import { parseMarkdown } from '../src/shared/doc.js';
import { chunkNarration } from '../src/narrate/chunk.js';

const md = await readFile('./samples/has-table-and-code.md', 'utf8');

const sections = parseMarkdown(md);
console.log('=== Sections ===');
for (const s of sections) {
  console.log(
    `[${s.index}] kind=${s.kind} title="${s.title}" | ${s.source.length} chars`,
  );
  console.log(`     preview: ${s.source.slice(0, 80).replace(/\n/g, ' ⏎ ')}...`);
}

console.log('\n=== Chunking test (120-char budget) ===');
const sample =
  'This is sentence one. This is sentence two, which is a bit longer than the first. And here is a third sentence that should also fit! Is there a fourth? Yes, here it is, and it keeps going to test how the chunker handles a longer run-on stretch of narration text that would normally be split across multiple sentences but here we just want to see it wrap.';
const chunks = chunkNarration(sample, 0, 0, 120);
for (const c of chunks) {
  console.log(`  chunk ${c.index} (${c.text.length} chars): ${c.text.slice(0, 50)}...`);
}
console.log(`  total chunks: ${chunks.length}`);

// Verify no chunk exceeds the budget.
const overBudget = chunks.filter((c) => c.text.length > 120);
if (overBudget.length) {
  console.error(`FAIL: ${overBudget.length} chunk(s) exceed the budget!`);
  process.exit(1);
}
console.log('OK: all chunks within budget.');
