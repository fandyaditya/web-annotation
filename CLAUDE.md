# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm install          # Install dependencies
npm run build        # Type-check + bundle to dist/
npm test             # Run vitest tests
```

To load the extension: open `chrome://extensions`, enable Developer Mode, click "Load unpacked", and select the `dist/` directory. You must re-run `npm run build` and reload the extension after every code change.

## Architecture

This is a Chrome MV3 extension bundled with Vite. There is no dev server — the build output in `dist/` is what Chrome loads directly.

Vite produces three separate entry points, each isolated by the browser:

| Entry | File | Context |
|---|---|---|
| `popup` | `popup.html` + `src/popup/popup.ts` | Extension popup window |
| `background` | `src/background/background.ts` | Service worker |
| `content` | `src/content/content.ts` | Injected into every page |

### Message flow

The popup sends `START_CURRENT_TAB_ANNOTATION` / `STOP_CURRENT_TAB_ANNOTATION` to the **background** service worker via `chrome.runtime.sendMessage`. The background resolves the active tab, then forwards `START_ANNOTATION` / `STOP_ANNOTATION` to the **content script** via `chrome.tabs.sendMessage`. If the content script isn't already loaded, the background injects it on demand via `chrome.scripting.executeScript` before retrying the message.

When the user stops annotation from within the page (Escape key), the content script sends `ANNOTATION_MODE_CHANGED` back to the background so it can update the badge/title.

Screenshot capture is also message-driven: the content script sends `CAPTURE_SCREENSHOT` to the background (which has the `tabs.captureVisibleTab` permission), and the background returns a PNG data URL.

### Content script (`src/content/content.ts`)

All in-page UI is managed by a single `AnnotationController` class. It creates its own DOM subtree (a fixed `div.web-annotation-root`) and injects a `<style>` tag directly on `<html>`, using `pointer-events: none` on the root so the overlay doesn't block page interaction except for the comment bubble form. UI elements are identified with a `data-web-annotation-ui` attribute so `isOwnUi()` can distinguish them from page content.

Key invariant: before capturing the screenshot, the controller hides its root (`setUiVisible(false)`) and waits two animation frames so the browser paints without the overlay before calling `CAPTURE_SCREENSHOT`.

Sessions are capped at 9 annotations (`MAX_ANNOTATIONS`). Annotations accumulate in `this.annotations[]` and are rendered together into a single composite image on every new annotation.

### Image rendering (`src/shared/imageRenderer.ts`)

Pure canvas rendering — no external image library. Runs inside the content script (has access to `document.createElement('canvas')`).

For each annotation a "zoom frame" is computed: the element's bounding rect is padded by `CROP_PADDING = 80px`, clamped to the viewport, then scaled so the crop fills `IMAGE_WIDTH = 1120px`. When the element is very large (>72% of viewport), a fixed-size fallback crop centred on the click point is used instead.

Frames are laid out in a grid up to `GRID_COLUMNS = 3` columns (`src/shared/imageRenderer.ts` `calculateFrameGridPositions`). The final canvas is `OUTPUT_WIDTH = 1600px` wide; the right `480px` is a white comment rail drawn by `drawCommentRail`.

### Shared utilities (`src/shared/`)

- `types.ts` — all cross-context TypeScript types and the discriminated union `ExtensionMessage`
- `imageRenderer.ts` — canvas rendering + layout math (tested)
- `color.ts` — extracts a readable hex color from a DOM element's computed style (tested)
- `domPath.ts` — builds a short CSS-selector-style path for an element

Tests live alongside their source files (`*.test.ts`) and run in a Node environment (no DOM — vitest's `environment: "node"` in `vite.config.ts`).
