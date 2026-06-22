#!/usr/bin/env node
// LiveKit voice agent entry point — "Talk to the document" mode.
//
// The document to converse about is supplied via room metadata as JSON-encoded
// narratized sections (the same format written by Phase A). This keeps the agent
// stateless across documents: a room's metadata defines what's being discussed.
import { defineAgent, cli, ServerOptions, type JobContext } from '@livekit/agents';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import type { Section } from '../shared/doc.js';
import { startDocumentSession } from './session.js';

// Default document narration to load for local `dev` testing, when the room
// carries no metadata. Set DOCS_TO_AUDIO_NARRATION to a JSON path.
const DEFAULT_NARRATION_PATH = process.env.DOCS_TO_AUDIO_NARRATION ?? '';

async function loadDocument(ctx: JobContext): Promise<Section[]> {
  // Prefer room metadata (production dispatch path).
  const metadata = ctx.room?.metadata;
  if (metadata) {
    try {
      const parsed = JSON.parse(metadata);
      const sections = validateSections(parsed);
      if (sections) {
        console.log(
          `Loaded document from room metadata: ${sections.length} sections`,
        );
        return sections;
      }
    } catch (e) {
      console.warn(
        `Room metadata present but not valid narration JSON (${e instanceof Error ? e.message : e}); falling back`,
      );
    }
  }

  // Fallback for local dev: a file path in env.
  if (DEFAULT_NARRATION_PATH && existsSync(DEFAULT_NARRATION_PATH)) {
    const parsed = JSON.parse(await readFile(DEFAULT_NARRATION_PATH, 'utf8'));
    const sections = validateSections(parsed);
    if (sections) {
      console.log(`Loaded document from ${DEFAULT_NARRATION_PATH}: ${sections.length} sections`);
      return sections;
    }
    throw new Error(`Narration file ${DEFAULT_NARRATION_PATH} is malformed`);
  }

  throw new Error(
    'No document available. Set room metadata to narration JSON, or set DOCS_TO_AUDIO_NARRATION to a file path.',
  );
}

/**
 * Validate that a parsed value is a usable Section[] for conversation.
 * Returns the sections if valid, or null if the shape is wrong.
 */
function validateSections(value: unknown): Section[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  for (const s of value) {
    if (typeof s !== 'object' || s === null) return null;
    const sec = s as Record<string, unknown>;
    if (typeof sec.title !== 'string' || typeof sec.source !== 'string') return null;
    // narration may be missing (will be synthesized on the fly in a future
    // enhancement), but if present must be a string.
    if (sec.narration !== undefined && typeof sec.narration !== 'string') return null;
  }
  return value as Section[];
}

export default defineAgent({
  entry: async (ctx: JobContext) => {
    const sections = await loadDocument(ctx);
    const session = await startDocumentSession(ctx, sections);
    console.log(`Agent session started for document with ${sections.length} sections.`);

    ctx.addShutdownCallback(async () => {
      console.log('Agent shutting down.');
      await session.close();
    });
  },
});

// When run directly (not imported), start the worker via the AgentsJS CLI.
// Use pathToFileURL for a cross-platform comparison that handles symlinks and
// Windows drive letters correctly.
import { pathToFileURL } from 'node:url';
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  cli.runApp(new ServerOptions({ agent: import.meta.filename }));
}
