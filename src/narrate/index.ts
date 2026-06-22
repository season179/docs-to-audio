#!/usr/bin/env node
import { Command } from 'commander';
import { renderDocument } from './render.js';

const program = new Command();

program
  .name('narrate')
  .description('Render a Markdown document into narrated audio.')
  .argument('<file>', 'path to a Markdown (.md) file')
  .option('-o, --output <dir>', 'output directory', './output')
  .option('--voice <name>', 'override the Gemini TTS voice (one of 30)')
  .option('--no-cache', 're-narratize even if a cached narration exists')
  .action(async (file: string, opts: { output: string; voice?: string; cache: boolean }) => {
    try {
      await renderDocument(file, {
        outputDir: opts.output,
        voice: opts.voice,
        noCache: !opts.cache,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`\nError: ${msg}`);
      process.exit(1);
    }
  });

program.parseAsync(process.argv);
