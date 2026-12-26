# Flux Workspace

**An offline-first, privacy-focused digital workspace combining an infinite whiteboard, a PDF reader and annotator, a Markdown/LaTeX editor, and study tools in a single web app.**

Flux runs entirely in the browser with no backend, no account, and no cloud database. Every board, document, and image stays on your device, and the app installs as a Progressive Web App (PWA) for full offline use across desktop, tablet, and mobile.

---

## Why Flux

I built Flux because I was tired of switching between separate apps every time I wanted to study or work on a project. I wanted one fast, unified space where I could sketch on an infinite canvas, read and highlight PDFs side by side, write structured notes in Markdown, and render LaTeX equations without friction.

---

## Features

### Infinite Whiteboard

- **High-performance Canvas engine:** Spatial block culling, a cached static layer, and incremental active-stroke rendering keep panning and zooming smooth on both desktop and touch devices.
- **Drawing & Highlighting:** Pen and highlighter tools (text, horizontal line, and rectangle highlights), stroke eraser, solid/dashed/dotted line styles, adjustable width/height and opacity, and a custom HSV/Hex color picker.
- **Stylus & Touch Ergonomics:** Automatic or manual palm rejection for Apple Pencil and other styluses, optional **Hold to Straighten** to snap freehand strokes into straight lines, and optional **Hold to Select** to keep the toolbar minimal.
- **Elements & Layout:** Lines with arrowheads, 45°/orthogonal snapping, and magnetic endpoint snapping; shapes (rectangle, circle, triangle, diamond, hexagon, star) with stroke and fill; images (from device or clipboard); locking, duplicating, cross-board copy/paste, and selection dimension badges (`px`, `mm`, `cm`, `m`, `in`, `ft`, `yd`, `pt`).
- **Customizable Workspace:** Dots, squares, lines, or blank background with adjustable spacing and opacity, plus per-board grid overrides. Dock the contextual edit bar to the top, bottom, left, or right for each tool type.

### Rich Notes, Markdown & LaTeX

- **Dual editor modes:** Switch between a distraction-free plain text editor and a Markdown + LaTeX editor with syntax highlighting.
- **Structured writing:** Formatting toolbar for bold, italic, underline, strikethrough, headings (`H1`–`H3`), bullet/numbered/task lists, indentation, blockquotes, inline code, code blocks, tables, links, horizontal dividers, and text alignment.
- **Navigation & Split View:** Headings index popover to jump directly to sections, plus a split-screen editor mode with live canvas preview.
- **Bundled Math Rendering:** Powered by KaTeX with self-hosted fonts and extended macros for calculus, linear algebra, probability, and European trigonometric notations.

### PDF Reader & Annotator

- **Integrated document viewer:** Drag and drop or import PDFs as preview cards on any board. Open them full-screen, minimized to a floating pill, or in split-screen alongside the whiteboard or text editor.
- **Annotations:** Highlight text, lines, or rectangular areas in five colors; place resizable comment pins; erase, move, and resize annotations with dedicated undo/redo history.
- **Reading tools:** Full-document text search, selectable text layer, zoom controls, fit-to-width/height, and configurable page navigation (auto-hiding arrow buttons or tap-to-turn edge zones with adjustable width).
- **Export:** Download annotated PDFs with highlights, comment pins, and embedded metadata generated locally via `pdf-lib`.

### File System, Library & Timers

- **Virtual File System:** Organize multiple isolated workspaces inside nested folders with search, sorting (Recent / A–Z), grid/list views, rename, duplicate, move, copy, and delete.
- **Library Popup:** Quickly manage **Boards** (with per-board grid settings), **Scenes** (saved camera bookmarks), **Documents** (PDFs in the current board, reorderable via drag and drop), and **Timers**.
- **Portable `.flux` Archives:** Export and import entire workspaces as single `.flux` files (ZIP archives containing project JSON and binary assets). Legacy `.zip` and `.json` files are also supported, along with an *Update from file* workflow.
- **Focus Timers:** Built-in presets (`5m`, `15m`, `25m`, `45m`) and custom timers using wall-clock timestamps, optional background keep-alive audio/MediaSession support, and browser notifications.

### Customization & Accessibility

- **Interactive Onboarding:** Guided setup wizard with live previews for language, device type, safe-area top margin, theme, layout, grid, gestures, editor mode, and PDF toolbar position.
- **Themes & UI Styles:** Dark, Light, and System polarity paired with four interface presets: **Flux Glass**, **Minimal Crisp**, **Compact Pro**, and **Analog**.
- **Flexible Chrome:** Swap top bar layout (Library left or right), add custom top margin for camera notches/status bars, and toggle the optional Gemini Companion quick-launch button.
- **Localization:** English and Italian included, with automatic system language detection.

---

## Quick Start

### Using Flux

1. Open the app in a modern browser (or install it as a PWA from your browser menu / Share sheet).
2. Create a new workspace or open the **File System** to organize folders and import `.flux` files.
3. Add elements from the bottom toolbar, paste images/PDFs/text from the clipboard, or drag and drop `.pdf` and `.flux` files directly onto the window.
4. Double-click a text note to edit it; press `Cmd/Ctrl + Enter` to save and close.
5. Click **Preview** on any PDF card to open the reader and start annotating.
6. Export your work regularly as a `.flux` archive (`Cmd/Ctrl + S`) for backup or transfer between devices.

### Running Locally

Flux uses plain HTML, CSS, and JavaScript with no build step required. Because Service Workers and local ES/fetch calls require HTTP, serve the directory with any static web server:

```bash
python3 -m http.server 8000
```

Then visit `http://localhost:8000` in your browser.

---

## Privacy & Offline Support

- **Local-first storage:** Workspaces and binary assets (PDFs and images) are stored locally in IndexedDB; preferences and session snapshots live in `localStorage`.
- **Full offline caching:** After the first visit, the Service Worker caches all application files, KaTeX fonts, PDF.js assets, and CMap character maps using a cache-first strategy.
- **No build or external runtime dependencies:** All third-party libraries are bundled locally under `lib/`.

---

## Tech Stack

- **Core:** Vanilla JavaScript, HTML5, CSS3 with custom design tokens
- **Rendering:** HTML5 Canvas 2D API, SVG `foreignObject` for LaTeX composition
- **Storage:** IndexedDB (`FluxWorkspaceDB`), `localStorage`, Service Worker Cache API
- **Bundled Libraries (`lib/`):**
  - `PDF.js` (PDF rendering, text layer, search, CMaps)
  - `pdf-lib` (exporting annotated PDFs)
  - `KaTeX` (math typesetting)
  - `marked.js` (Markdown parsing)
  - `JSZip` (`.flux` archive import/export)

---

## Project Structure

```text
flux-workspace/
├── index.html          # App shell, overlays, modals, and script entry points
├── app.js              # Main FluxApp controller
├── sw.js               # Offline cache-first Service Worker
├── manifest.json       # PWA manifest
├── css/
│   ├── tokens.css      # Design tokens (colors, spacing, radii, z-index)
│   ├── themes/         # Light mode and UI style presets
│   └── components/     # Feature stylesheets (whiteboard, PDF, editors, VFS, settings)
├── js/
│   ├── app/            # Clipboard, editor commands, snapshots, settings controller
│   ├── core/           # Color utils, geometry, i18n, Markdown/LaTeX parser
│   ├── engine/         # Whiteboard engine and PDF viewer/search/annotations/exporter
│   ├── locales/        # English and Italian translation dictionaries
│   ├── storage/        # IndexedDB wrapper, KaTeX font service, .flux I/O
│   └── ui/             # View adapters, icons, templates, settings pages, theme manager
└── lib/                # Self-hosted KaTeX, marked, PDF.js (+ CMaps), pdf-lib, JSZip
```

---

## License

See the [LICENSE](LICENSE) file for details.

## Contact

For questions, feedback, or bug reports: `nicolacanzonieri2003@gmail.com`
