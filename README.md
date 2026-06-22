# docs-to-audio

Render a Markdown document into narrated audio, then talk to it by voice.

Two modes, one codebase:

- **Phase A — Listen:** a CLI turns a `.md` file into a single `.wav` where tables, code, and lists have been converted to natural spoken-word prose by an LLM, then spoken by Gemini TTS. No realtime stack involved.
- **Phase B — Talk:** a LiveKit voice agent loads the same document as context so you can ask questions about it, summarize sections, or navigate ("skip the code"), replying in the same Gemini voice.

## Architecture

```
                ┌─────────────────────────────────────────┐
                │  shared/doc.ts  (runs once, cached)      │
  *.md  ───────▶│  markdown → sections → GLM-5.2 narratize │── narratized prose (JSON)
                │                          (Z.ai)          │
                └─────────────────────────────────────────┘
                   │                              │
        ┌──────────▼──────────┐         ┌─────────▼──────────────────────┐
        │  Phase A: LISTEN    │         │  Phase B: TALK                  │
        │  (offline render)   │         │  (LiveKit realtime agent)       │
        │                     │         │                                 │
        │  prose → chunk →    │         │  Cartesia STT (ears)            │
        │  Gemini TTS →       │         │  → GLM-5.2 LLM (brain, Z.ai)    │
        │  concat PCM →       │         │  → custom Gemini TTS (voice)    │
        │  .wav + manifest    │         │  Silero VAD                     │
        └─────────────────────┘         └─────────────────────────────────┘
```

The **narratization prompt** (`shared/prompts/narrate.ts`) and the **Gemini TTS adapter** (`tts-plugin/gemini-tts.ts`) are shared across both phases.

## Requirements

- Node.js ≥ 22
- API keys for: **Z.ai** (GLM-5.2 chat), **OpenRouter** (Gemini TTS), **Cartesia** (STT, Phase B only), and a **LiveKit Cloud** project (Phase B only)

## Setup

```bash
npm install
cp .env.example .env
# fill in your keys
```

## Phase A — render a document

```bash
npm run narrate -- samples/has-table-and-code.md
# → output/has-table-and-code.wav
# → output/has-table-and-code.manifest.json
```

Options: `-o <dir>` output directory, `--voice <Name>` Gemini voice, `--no-cache` skip the cached narratization.

## Phase B — talk to a document

```bash
npm run dev:agent
```

Then connect via the LiveKit playground. (Phase B is in progress.)

## Status

- [x] Phase A (Listen) — scaffold + narratization + TTS pipeline
- [ ] Phase B (Talk) — LiveKit agent + custom Gemini TTS adapter

## Design notes

- The Gemini TTS model is **TTS-only** — it cannot reason or chat. GLM-5.2 (via Z.ai, OpenAI-compatible) drives both the offline narratization and the live conversation.
- The TTS input limit (~8K tokens) forces prose to be chunked into ~6K-char pieces on sentence boundaries before synthesis.
- Only `shared/doc.ts` knows about Markdown. Adding PDF/HTML/DOCX support later means adding a parser that emits the same `Section[]` shape — the rest of the pipeline is unchanged.
