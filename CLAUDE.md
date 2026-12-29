# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev    # Start development server
npm run build  # Production build
npm run lint   # ESLint
```

No test suite is configured.

## Architecture

This is a Next.js portfolio site with five main pages: home (`/`), projects (`/projects`), about (`/about`), an interactive graffiti canvas (`/graffiti`), and pixelsound (`/pixelsound`).

### Graffiti Canvas

The most complex feature. Users collaboratively draw on a shared canvas backed by AWS S3. Canvas state is serialized as YAML, compressed with lz-string, and stored at `s3://rytrose-personal-website/`. Drawing uses Fabric.js with a custom spray-paint brush (`utils/fabric/models/GraffitiBrush.js`) that emits particles (`GraffitiParticle.js`) grouped into strokes (`GraffitiGroup.js`).

Sound synthesis runs through Elementary Audio (`@elemaudio/web-renderer`) with Tone.js for setup. Each brush stroke's HSL color maps to pitch/octave; stroke density maps to note probability. See `utils/sound/GraffitiSound.js`.

Visitor state (paint color, brush settings) is persisted in localStorage via `hooks/useVisitor.js` with a `useReducer` pattern.

### pixelsound

`/pixelsound` runs [pixelsound](https://github.com/rytrose/pixelsound), a Go program compiled to WebAssembly that turns image pixels into sound. Its source is the git submodule `pixelsound/` (clone with `--recursive`, or run `git submodule update --init`); its JS API is documented in `pixelsound/README.md`.

- The build in `public/pixelsound/` (`pixelsound.wasm`, the matching `wasm_exec.js`, `VERSION`) is **committed**, so Vercel needs no Go. `npm run build:pixelsound` rebuilds it (needs Go).
- `.githooks/pre-commit` (enabled by `npm install` via `core.hooksPath`) rebuilds and stages it whenever the committed submodule pointer doesn't match `VERSION`, and refuses if the submodule checkout is dirty or isn't the staged commit. When the pointer changes, it also refuses a pixelsound commit that isn't on a remote branch (it fetches once to check), since Vercel couldn't fetch it. `predev` only warns.
- To change pixelsound: edit in `pixelsound/` (`git switch master` first: submodules start detached), commit and push there, then `git add pixelsound` and commit here.
- `utils/pixelsound.js` loads the runtime once per page load (it can't be restarted) and prepares images; `components/pixelsound/PixelsoundPlayer.js` owns the canvas, input and drawing. Audio starts only from a click (`pixelsound.init()`).

### State Management

No external state library — plain React hooks throughout. Persistent state lives in S3 (canvas) and localStorage (visitor preferences).

### Key Custom Hooks

- `useVisitor()` — visitor UUID + paint state in localStorage
- `useFabric(options)` — Fabric.js canvas lifecycle with cleanup
- `useResizeObserver()` — responsive canvas resizing
- `useTailwindBreakpoint(breakpoint)` — detects Tailwind breakpoint matches

### AWS / S3

Images and graffiti state are stored in S3 bucket `rytrose-personal-website`. The API route `pages/api/graffiti.js` handles reads/writes. S3 client is initialized in `utils/s3.js`. Required env vars:

```
RYTROSE_AWS_ACCESS_KEY_ID
RYTROSE_AWS_SECRET_ACCESS_KEY
RYTROSE_ADMIN_KEY
```

Remote image domain for Next.js Image: `https://rytrose-personal-website.s3.amazonaws.com/portfolio-site/**`

### Styling

Tailwind CSS with two custom fonts: Poppins (`font-sans`) and DM Serif Text (`font-serif`). Custom breakpoint `can-hover` for hover-capable devices. Font variables are injected in `pages/_app.js` and consumed via CSS variables in `styles/globals.css`.

### Notable Config

- `reactStrictMode: false` in `next.config.js` (intentional — Fabric.js canvas has issues with double-mount in strict mode)
- Color palette generation uses `utils/color.js` with `prando` for deterministic randomness seeded by date
