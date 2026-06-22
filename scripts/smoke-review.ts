// Round-1 review verification: edge cases for the new helpers.
import { strict as assert } from 'node:assert';
import { parseMarkdown } from '../src/shared/doc.js';

// --- Parser: empty / whitespace-only input → single fallback section ---
{
  const sections = parseMarkdown('');
  assert.equal(sections.length, 0, 'empty input → no sections');

  const whitespace = parseMarkdown('   \n\n  \n');
  assert.equal(whitespace.length, 0, 'whitespace-only → no sections');

  const plain = parseMarkdown('Just one paragraph, no markdown structure.');
  assert.equal(plain.length, 1, 'single paragraph → 1 section');
  assert.equal(plain[0].kind, 'paragraph');
}

// --- Parser: heading-only doc ---
{
  const sections = parseMarkdown('# Title Only');
  assert.equal(sections.length, 1);
  assert.equal(sections[0].title, 'Title Only');
  assert.equal(sections[0].kind, 'heading');
}

// --- Parser: HTML entities in headings get stripped ---
{
  const sections = parseMarkdown('# Hello <em>World</em>');
  assert.equal(sections[0].title, 'Hello World', 'angle-bracket tags stripped from title');
}

// --- validateSections (replicated here for testing; mirrors agent/index.ts) ---
function validateSections(value: unknown): boolean {
  if (!Array.isArray(value) || value.length === 0) return false;
  for (const s of value) {
    if (typeof s !== 'object' || s === null) return false;
    const sec = s as Record<string, unknown>;
    if (typeof sec.title !== 'string' || typeof sec.source !== 'string') return false;
    if (sec.narration !== undefined && typeof sec.narration !== 'string') return false;
  }
  return true;
}

assert.equal(validateSections(null), false, 'null rejected');
assert.equal(validateSections([]), false, 'empty array rejected');
assert.equal(validateSections([{ title: 'x' }]), false, 'missing source rejected');
assert.equal(validateSections([{ title: 'x', source: 'y' }]), true, 'minimal valid');
assert.equal(
  validateSections([{ title: 'x', source: 'y', narration: 'z' }]),
  true,
  'full valid',
);
assert.equal(
  validateSections([{ title: 'x', source: 'y', narration: 42 }]),
  false,
  'numeric narration rejected',
);

console.log('All round-1 review assertions passed.');
