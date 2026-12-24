# Changelog

All notable changes to Plyform are listed here. Versions follow [Semantic Versioning](https://semver.org/).

## [0.2.1] — 2026-12-24

### Fixed
- CNC router: parts are now at least one endmill diameter plus 2 mm apart, and that far from the edge. Before, the default 3 mm gap was narrower than the endmill.

## [0.2.0] — 2026-12-24

### Techniques
- Waffle grid: per-rib movement (`W` gizmo, numeric input, `Alt + arrows`) with collision clamping, grid pitch/yaw, and editable crossing angle.
- Spine and ribs: 1–3 configurable spines (X/Y offset, tilt pitch and yaw) crossed by transverse half-lap ribs.
- Radial stereotomy: vertical or horizontal central axis (X/Y offset, pitch/yaw), half-plane ribs (`360° / n` or custom angles) avoiding pole congestion, and 0–2 horizontal slotted core rings.
- Optional slotted base plate generating a single continuous bottom plate with calibrated female slots (`CUT_INNER`) and solid bridges at crossings.
- Universal 2.5D slot width compensation (`t_ent / sin(θ) + t_rec * |cot(θ)| + fitClearance`) for non-orthogonal joints, with automatic diagnostic warning and 1-click fix to `45°` when `θ < 45°`.
- Papercraft unfolding (`src/unfold.js`, zero new dependencies via `SimplifyModifier` + `mergeVertices`): interactive decimation (`40–400` triangles), BFS unfolding into collision-free 2D islands with paired glue tabs (`P1 ↔ P1`), faceted 3D island preview linked to sheets, and dedicated SVG/DXF export layers (`CUT`, `MOUNTAIN_FOLD` dashed, `VALLEY_FOLD` dotted, `ENGRAVE_TEXT`).

### Editing
- Non-destructive 3D modifier stack (`src/modifiers.js`, lazy-loaded `three-bvh-csg@0.0.17` + `three-mesh-bvh@0.7.8` via CDN `importmap`): cut/flatten (`box`, `plane`) and add pedestal/block (`box`, `cylinder`) with eye toggle, reorder, delete, numeric X/Y/Z fields, 3D gizmos (`W` move, `E` rotate, `R` scale), mesh validation/diagnostics with 1-click disable, Undo/Redo, and `Ctrl+K` commands. The original STL/OBJ mesh is never altered.

### Materials and output
- Manufacturing profiles (`Laser` / `CNC Router` / `3D Print`) with editable Material × Process presets, undo/redo, command palette integration, and optional `?process=` URL parameter.
- Laser mode: configurable `kerf`, `fitClearance`, and toggleable geometric kerf compensation on export (`kerf/2`).
- CNC Router mode: commercial endmill presets (`2`, `3`, `3.175`, `4`, `6` mm), `dogbone` and `tbone` corner reliefs applied strictly to internal corners of assembly slots, nominal geometry export (no tool-radius offset to avoid double CAM compensation), and automatic diagnostics for slots, dowel holes, and internal pockets narrower than the endmill with one-click fixes.
- 3D Print mode: `xyCompensation` horizontal allowance and editable build plate dimensions.
- Differentiated SVG/DXF export layers (`CUT_INNER` magenta emitted before `CUT_OUTER` red, `SCORE_GUIDE` blue, `ENGRAVE_TEXT` black).
- Multi-thickness support: repeating thickness patterns (e.g. `6, 3` ABAB) for stacked/twist slices, independent axis thickness (`A`/`B`) for waffle grids, and per-slice/rib thickness overrides with undo/redo and multi-select support.
- Accumulated slice positioning (replacing linear `i * t`) to keep manual moves overlap-free, dynamic waffle slot widths reading the crossing rib's actual thickness, and per-piece extrusion in 3D and STL output.
- Grouped nesting partitioned by `(materialId, thickness)` with per-group sheet counts, utilization summary bar, and descriptive filenames in `.zip` exports (e.g. `sheet-01_MDF-3mm.dxf` / `hoja-01_MDF-3mm.dxf`).

### Interface
- Resizable split-pane divider between the 3D view and sheets (200 px minimum per pane, saved in `localStorage`, double-click to reset).
- Quick view mode selector in the top bar (`3D`, `Split`, `Sheets`, shortcuts `Shift+1` / `Shift+2` / `Shift+3`) and in the command palette (`Ctrl+K`).
- Collapsible left tools panel with top-bar toggle (`B` / `Ctrl+B`), edge restore tab, and `localStorage` persistence; real-time 3D camera resize without distortion or losing selection.

### Fixed
- Big OBJ files (tens of thousands of triangles) no longer fail to open.
- Cut and block modifiers work on meshes with inverted faces, and only warn when the original mesh has holes.
- Dowels in hollow objects start from the rings instead of the solid caps, so they run through many more slices. A new diagnostic says when they join less than half of them.
- Papercraft islands stop growing before they get bigger than the sheet.

## [0.1.0] — 2026-12-06, first public version

### Techniques
- Stacked slices in Z, X, Y or any tilted direction.
- Twist: each slice turns a set number of degrees more than the one below.
- Waffle grid: ribs in X and Y with half slots calculated at every crossing, and an adjustable slot clearance.
- Ribs and spine, radial, slotted base and papercraft unfolding are shown as "coming soon".

### Editing
- Every slice can be moved, rotated, hollowed or removed on its own: by dragging it in 3D, with the move and rotate tool, with exact values or with Alt + arrow keys.
- Gap modes: the object grows, or keeps its size.
- Multiple selection, undo and redo, command palette (Ctrl+K), diagnostics with one-click fixes.

### Materials and output
- MDF, corrugated cardboard, chipboard, plywood, acrylic and 3D printing, with typical thicknesses and kerf.
- Hollowing, automatic dowel holes and scored glue guides.
- Nesting with best-fit rotation and small parts placed inside the holes of bigger ones.
- SVG and DXF with cut, score and engrave layers; STL per print plate or per slice; every export in a single .zip.

### Interface
- Four stages (Model, Slicing, Assembly, Sheets), with the 3D view and the sheets side by side and linked.
- English and Spanish, light and dark themes.
- Direct links such as `?example=vase&tech=waffle&lang=es`.
