# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview
An open-source Claude Code plugin that combines LLM intelligence + static analysis to produce interactive dashboards for understanding codebases. Installed via `/plugin marketplace add Lum1104/Understand-Anything`.

## Architecture
- **pnpm monorepo** (`pnpm@10.6.2`) with three workspace packages plus a homepage site
- **understand-anything-plugin/** — Claude Code plugin containing all source code:
  - **packages/core** (`@understand-anything/core`) — Shared analysis engine (types, persistence, tree-sitter, search, schema, tours, plugins). Pure Node library, no React/JSX.
  - **packages/dashboard** (`@understand-anything/dashboard`) — React 19 + TypeScript web dashboard (React Flow v12, Zustand, TailwindCSS v4, Dagre layout). Private package, not published.
  - **src/** — Skill TypeScript source for `/understand-chat`, `/understand-diff`, `/understand-explain`, `/understand-onboard`
  - **skills/** — Skill SKILL.md definitions
  - **agents/** — Agent markdown definitions (project-scanner, file-analyzer, architecture-analyzer, tour-builder, graph-reviewer)
- **homepage/** — Astro static site deployed to GitHub Pages

### Package dependency chain
`@understand-anything/dashboard` → `@understand-anything/core` (via workspace:)
`@understand-anything/skill` → `@understand-anything/core` (via workspace:)

Core uses **subpath exports** (`./search`, `./types`, `./schema`) to avoid pulling Node.js modules (tree-sitter, fs) into dashboard browser bundles. When adding new exports to core, maintain this separation.

## Dashboard Design Constraints
- Dark luxury theme: deep blacks (#0a0a0a), gold/amber accents (#d4a574), DM Serif Display typography
- Graph-first layout: 75% graph + 360px right sidebar
- No ChatPanel or Monaco Editor — do not add these
- Sidebar: ProjectOverview (default) → NodeInfo (node selected) → LearnPanel (Learn persona)
- Code viewer: styled summary overlay (slides up from bottom on file node click)
- Schema validation on graph load with error banner
- Vite dev server has custom middleware to serve knowledge-graph.json from `.understand-anything/` directory

## Agent Pipeline
The `/understand` command orchestrates 5 agents in phases (0–7):
1. **project-scanner** (sonnet) — Discover files, languages, frameworks → `scan-result.json`
2. **file-analyzer** (opus, up to 3 concurrent, batches of 5–10 files) — Extract functions, classes, imports → `batch-<N>.json`
3. Assemble phase — Merge batch results into nodes/edges
4. **architecture-analyzer** (opus) — Identify architectural layers → `layers.json`
5. **tour-builder** (opus) — Generate guided learning tours → `tour.json`
6. **graph-reviewer** (sonnet) — Validate completeness and fix issues → `review.json`
7. Save phase — Write `knowledge-graph.json`, clean up intermediates

All intermediate results go to `.understand-anything/intermediate/` on disk (not returned to context). Supports incremental updates — only re-analyzes changed files. `/understand` auto-triggers `/understand-dashboard` after completion.

## Key Commands
```bash
pnpm install                                          # Install all deps (auto-builds core via prepare script)
pnpm build                                            # Build all packages recursively
pnpm test                                             # Run all tests (vitest)
pnpm dev:dashboard                                    # Start dashboard dev server

# Per-package
pnpm --filter @understand-anything/core build         # Build core (tsc → dist/)
pnpm --filter @understand-anything/core test          # Run core tests
pnpm --filter @understand-anything/skill build        # Build plugin (tsc → dist/)
pnpm --filter @understand-anything/skill test         # Run plugin tests
pnpm --filter @understand-anything/dashboard build    # Build dashboard (tsc + vite build)

# Run a single test file
pnpm --filter @understand-anything/core test src/__tests__/specific-file.test.ts
```

## Conventions
- TypeScript strict mode everywhere, target ES2022, module ESNext, moduleResolution bundler
- Dashboard uses stricter flags: `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`
- Vitest for testing (not Jest)
- ESM modules (`"type": "module"`) throughout
- Knowledge graph JSON lives in `.understand-anything/` directory of analyzed projects
- Metadata (commit hash, timestamps) stored in `.understand-anything/meta.json`

## Versioning
When pushing to remote, bump the version in **both** of these files (keep them in sync):
- `understand-anything-plugin/package.json` → `"version"` field
- `.claude-plugin/marketplace.json` → `plugins[0].version` field

## Workspace Configuration
- Root `pnpm-workspace.yaml` includes: `understand-anything-plugin/packages/*`, `understand-anything-plugin`, `homepage`
- `.npmrc`: `shamefully-hoist=false`, `strict-peer-dependencies=false`
- CI: Only homepage deployment via GitHub Pages (`.github/workflows/deploy-homepage.yml`), no CI for core/dashboard/skill
