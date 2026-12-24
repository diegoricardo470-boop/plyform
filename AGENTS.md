# AGENTS.md — guide for AI coding agents

This file is for AI agents (Codex, Antigravity/Gemini, Claude Code and others) working on Plyform. Read it before changing anything. Humans: see [README.md](README.md) and [CONTRIBUTING.md](CONTRIBUTING.md).

## What Plyform is

A free, open source web app (GPL-3.0-or-later) that turns a 3D model (STL/OBJ) into flat parts for laser cutting or 3D printing: stacked slices, twisted slices or an interlocking waffle grid. It nests the parts on sheets and exports SVG, DXF and STL. It replaces discontinued tools such as Autodesk 123D Make.

**Core design principle:** global settings (thickness, spacing, hollowing) only create the first proposal. After that, every slice can be edited on its own (moved, rotated, hollowed, removed, gap opened) and everything else is recalculated from the original model without breaking. Never trade this away for a simpler implementation.

- Live site (GitHub Pages, served from `main`): https://diegoricardo470-boop.github.io/plyform/
- Repository: https://github.com/diegoricardo470-boop/plyform
- Maintainer: Diego Navarro. He speaks Spanish: talk to him in Spanish. Code, comments and commit messages stay in English.

## Current state (v0.2.1, published)

Done:
- Techniques: stacked slices (Z, X, Y or tilted), twist, waffle grid with adjustable slot clearance.
- Per-slice editing: drag in 3D, move/rotate tool (W / E), exact values, Alt + arrows, multi-select, undo/redo, command palette (Ctrl+K), diagnostics with one-click fixes.
- Materials with thicknesses and kerf, hollowing, dowel holes, scored glue guides, nesting, SVG/DXF/STL export in one .zip.
- Four stages (Model, Slicing, Assembly, Sheets), English and Spanish, light and dark themes, URL parameters (`?example=vase&tech=waffle&lang=es`).
- Collapsible and resizable workspace UI (Phase 1): draggable split-pane divider with 200 px minimum on both panes saved in `localStorage`, quick topbar view selector (`3D` / `Split` / `Sheets`, `Shift+1` / `Shift+2` / `Shift+3`), and collapsible side panel (`B` / `Ctrl+B` + edge tab) integrated with the command palette (`Ctrl+K`) and real-time 3D resize without stretching or losing selection.
- Manufacturing profiles (Phase 2): `P.mfg` with Material × Process presets (`laser` / `cnc` / `print`), optional laser kerf compensation toggle (`kerf/2`), nominal CNC Router exports (no tool-radius offset), `dogbone` / `tbone` reliefs applied only to internal corners of assembly slots, automatic CNC diagnostics with one-click fixes (narrow slots, dowel holes, internal pockets), 3D print `xyCompensation` and build plate size, differentiated CAM layers (`CUT_OUTER`, `CUT_INNER`, `SCORE_GUIDE`, `ENGRAVE_TEXT`), command palette entries, and optional `?process=laser|cnc|print` URL parameter.
- Multi-thickness and grouped nesting (Phase 3): per-slice/rib `S.ov[i].thickness` override inheriting from repeating `P.thickPattern` (e.g. `6, 3` ABAB for stacked/twist), independent axis thickness (`P.thickA` / `P.thickB`) for waffle, accumulated Z positions preventing false 3D overlaps, dynamic waffle slot widths reading the crossing rib's real thickness, real-thickness 3D/STL extrusion, and nesting partitioned by `(materialId, thickness)` with per-group utilization summary and labeled `.zip` sheet filenames (e.g. `sheet-01_MDF-3mm.dxf`).
- Planar techniques & universal tilt (Phase 4):
  - Individual waffle/rib movement (`W` gizmo, numeric input, `Alt + arrows`) with parallel collision clamping and automatic slot recalculation.
  - Optional slotted base plate (`slottedBase` + margin) generating a single continuous base with calibrated female slots in `CUT_INNER` (3 mm solid bridges at crossings).
  - Spine & Ribs (`ribs`): 1–3 spines with X/Y offsets, pitch tilt and yaw orientation crossed by transverse half-lap ribs.
  - Radial stereotomy (`radial`): configurable axis (vertical/horizontal, X/Y offset, pitch/yaw), half-plane ribs (uniform `360° / n` or custom angles) avoiding pole congestion, and 0–2 horizontal slotted core rings.
  - Universal 2.5D oblique slot width formula (`w = t_ent / sin(θ) + t_rec * |cot(θ)| + fitClearance`) with automatic diagnostic warning and 1-click fix to `45°` when `θ < 45°`.
- Non-destructive 3D modifiers (Phase 5): `src/modifiers.js` using lazy-loaded `three-bvh-csg@0.0.17` and `three-mesh-bvh@0.7.8` via CDN `importmap` (zero build step). Supports `subtract` (`box`, `plane`) and `union` (`box`, `cylinder`) modifier stack evaluated over `S.basePos` without touching `S.raw`, eye toggle, reorder, delete, exact numeric X/Y/Z inputs, 3D `W`/`E`/`R` gizmos, mesh sanitization/diagnostics with 1-click disable, Undo/Redo, and `Ctrl+K` integration.
- Papercraft unfolding (Phase 6): `src/unfold.js` (zero new external dependencies — uses `SimplifyModifier` and `mergeVertices` from `three@0.170.0`). Includes interactive triangle decimation (`40–400` faces with pre-clustering for dense meshes), BFS spanning-tree unfolding into collision-free 2D islands (SAT), mountain/valley dihedral fold classification, paired glue tabs (`P1 ↔ P1`), faceted 3D island preview with bidirectional selection, dedicated SVG/DXF export layers (`CUT`, `MOUNTAIN_FOLD` dashed, `VALLEY_FOLD` dotted, `ENGRAVE_TEXT` with DXF `LTYPE` tables), and `w_unfold_dense` diagnostic with 1-click fix (`120` triangles).

Next (shown as "coming soon" in the app and in the README roadmap):
- Smart assembly guides and step-by-step 3D animation player (Phase 7).
- Nesting by real outline, not only by bounding box.
- Heavy computation in the background (Web Worker), so big models never freeze the page.
- STEP and 3MF import.

Keep this section and [CHANGELOG.md](CHANGELOG.md) up to date when you finish a change, so the next agent knows what happened.

## Code map

No build step and no frameworks: plain ES modules in `src/`, loaded by `index.html`. three.js and Clipper come from a CDN.

| File | What it does |
|---|---|
| `index.html` | page layout |
| `src/styles.css` | styles and themes |
| `src/main.js` | start-up, stages, command palette, keyboard, model loading |
| `src/core.js` | shared parameters (`P`), state (`S`), materials, techniques, version |
| `src/i18n.js` | every interface text, in English **and** Spanish |
| `src/geometry.js` | polygon helpers (Clipper), mesh slicing, cutting frames |
| `src/slicer.js` | slices for each technique |
| `src/nest.js` | placing parts on sheets |
| `src/export.js` | SVG and DXF output |
| `src/viewer.js` | 3D view, selection, move and rotate tools |
| `src/actions.js` | undo/redo, parameters, per-slice adjustments |
| `src/panels.js` | status bar, slice list, inspector, sheets, STL and .zip output |

A new technique usually touches `core.js` (`TECHS` lists each technique with 1 = available, 0 = coming soon), `slicer.js` (generate the slices), `i18n.js` (texts in both languages) and sometimes `panels.js` and `export.js`.

## Rules

- Two-space indentation, names and comments in English, no new dependencies or build tools without asking.
- Any text the user sees goes in `src/i18n.js` in both languages. No hard-coded strings in other files.
- Keep the license and attribution intact: do not remove or edit `LICENSE`, `NOTICE` or the author credit in the About dialog (`#about` in `index.html`, texts `about_*` in `src/i18n.js`).
- Do not add personal data (emails, local paths, private notes) to any file: this repository is public.

## How to test

```bash
python -m http.server 8000
# open http://localhost:8000
```

Before saying a change works, check by hand in the browser:
1. Load the three examples (stone, vase, knot) with each technique.
2. Select a slice, move it, undo and redo.
3. Export SVG, DXF and STL.
4. The browser console shows no errors.
5. Both languages and both themes, if you touched the interface.

## Git

- Branch `main` is published live by GitHub Pages: **never push without Diego's explicit OK.** Commit locally and let him review first.
- Use the git identity already configured in this repository (GitHub noreply address). Never commit with a personal email.
- One focused change per commit, message in English. When a version is released, bump `VERSION` in `src/core.js` and add an entry to `CHANGELOG.md`.
