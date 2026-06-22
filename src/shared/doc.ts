import { marked } from 'marked';
import type { Token, Tokens } from 'marked';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, basename, extname, join } from 'node:path';
import { narratize } from './llm.js';

/**
 * A logical chunk of a document that can be narratized and synthesized on its own.
 *
 * `source` is the raw Markdown for the section; `narration` is the spoken-word
 * prose produced by the LLM. `kind` helps the pipeline and the prompt make
 * decisions (e.g. code blocks get summarized, not read).
 */
export interface Section {
  /** 0-based index in the document. */
  index: number;
  /** Best-effort human title for the section, for the manifest. */
  title: string;
  /** Structural kind, inferred from the markdown. */
  kind: 'heading' | 'paragraph' | 'code' | 'table' | 'list';
  /** Raw markdown source of the section. */
  source: string;
  /** Narratized prose. Filled in by `narratizeDoc`. */
  narration?: string;
}

/**
 * Parse a Markdown string into narratizable sections.
 *
 * Strategy: split on top-level headings (## or #) so each subsection becomes
 * its own section. Within a heading block, code fences and tables are already
 * kept intact. If there's no heading structure, fall back to one section per
 * top-level block (paragraph / code / table / list).
 */
export function parseMarkdown(markdown: string): Section[] {
  const sections: Section[] = [];
  const tokens = marked.lexer(markdown);

  // Group tokens: each heading starts a new section; non-heading docs group by
  // block type.
  let current: { title: string; kind: Section['kind']; parts: Token[] } | null =
    null;

  const flush = () => {
    if (!current || current.parts.length === 0) return;
    const source = current.parts
      .map((t) => ('raw' in t && t.raw ? t.raw : ''))
      .join('')
      .trim();
    if (source) {
      sections.push({
        index: sections.length,
        title: current.title,
        kind: current.kind,
        source,
      });
    }
    current = null;
  };

  const kindOf = (t: Token): Section['kind'] => {
    switch (t.type) {
      case 'heading':
        return 'heading';
      case 'code':
        return 'code';
      case 'table':
        return 'table';
      case 'list':
        return 'list';
      default:
        return 'paragraph';
    }
  };

  // A "structural" block (code/table/list) gets its own dedicated section so the
  // narratization prompt can apply the right treatment (summarize code, read
  // table values, weave lists) without bleeding into surrounding prose.
  const isStructural = (t: Token): boolean =>
    t.type === 'code' || t.type === 'table' || t.type === 'list';

  for (const tok of tokens) {
    if (tok.type === 'heading') {
      // A heading starts a new section. Flush the previous one.
      flush();
      const headingTok = tok as Tokens.Heading;
      const title = headingTok.text.replace(/<[^>]+>/g, '').trim();
      current = {
        title: title || `Section ${sections.length + 1}`,
        kind: 'heading',
        parts: [tok],
      };
    } else if (isStructural(tok)) {
      // Structural blocks always become their own section.
      flush();
      current = {
        title: sections.length === 0 ? 'Introduction' : `Section ${sections.length + 1}`,
        kind: kindOf(tok),
        parts: [tok],
      };
      flush();
    } else {
      // Paragraphs and other prose: attach to the current section, or start one.
      if (!current) {
        current = {
          title: sections.length === 0 ? 'Introduction' : `Section ${sections.length + 1}`,
          kind: 'paragraph',
          parts: [tok],
        };
      } else {
        current.parts.push(tok);
      }
    }
  }
  flush();

  // Fallback: if parsing produced nothing useful, treat the whole doc as one
  // paragraph section.
  if (sections.length === 0 && markdown.trim()) {
    sections.push({
      index: 0,
      title: 'Document',
      kind: 'paragraph',
      source: markdown.trim(),
    });
  }

  return sections;
}

/**
 * Read a markdown file from disk.
 */
export async function readMarkdownFile(filePath: string): Promise<string> {
  if (!existsSync(filePath)) {
    throw new Error(`File not found: ${filePath}`);
  }
  if (extname(filePath).toLowerCase() !== '.md') {
    throw new Error(
      `Only Markdown (.md) files are supported in v1. Got: ${extname(filePath) || '(none)'}`,
    );
  }
  return readFile(filePath, 'utf8');
}

/**
 * Narratize every section of a document, writing the result to a JSON cache
 * file next to the output. Reuses the cache unless `noCache` is set.
 */
export async function narratizeDoc(
  markdownPath: string,
  markdown: string,
  cacheDir: string,
  opts: { noCache?: boolean } = {},
): Promise<Section[]> {
  const baseName = basename(markdownPath, extname(markdownPath));
  const cachePath = join(cacheDir, `${baseName}.narration.json`);

  if (!opts.noCache && existsSync(cachePath)) {
    const cached = JSON.parse(await readFile(cachePath, 'utf8')) as Section[];
    // Validate cache shape.
    if (Array.isArray(cached) && cached.every((s) => 'narration' in s)) {
      return cached;
    }
  }

  const sections = parseMarkdown(markdown);
  console.log(`  parsed ${sections.length} section(s)`);

  for (const section of sections) {
    try {
      section.narration = await narratize(section.source);
      console.log(
        `  narratized [${section.index}] "${section.title}" (${section.kind}) → ${section.narration.length} chars`,
      );
    } catch (err) {
      throw new Error(
        `Narratization failed for section ${section.index} ("${section.title}"): ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  await mkdir(dirname(cachePath), { recursive: true });
  await writeFile(cachePath, JSON.stringify(sections, null, 2), 'utf8');
  console.log(`  cached narration → ${cachePath}`);

  return sections;
}
