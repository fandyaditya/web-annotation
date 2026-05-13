# Web Annotation

Chrome MV3 extension for annotating visible `div` elements and copying a zoomed annotated screenshot to the clipboard.

https://github.com/user-attachments/assets/555f144e-fe2f-4f21-a269-9fcca09d0788

## Run

```bash
npm install
npm run build
```

Load `dist/` from `chrome://extensions` with Developer Mode enabled.

## Test

```bash
npm test
```

## Current MVP

- Start/stop annotation mode from the popup.
- Highlight hovered `div` elements with a light blue overlay.
- Show a floating inspector with color, text preview, and DOM hierarchy.
- Add comments from a compact in-page bubble.
- Keep multiple numbered annotations visible during the session.
- Capture each annotation's visible viewport, render up to 9 zoom frames in a 3x3 grid with a right-side comment rail, and copy the generated PNG to the clipboard.
