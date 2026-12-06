# Changelog

All notable changes to Plyform are listed here. Versions follow [Semantic Versioning](https://semver.org/).

## [0.1.0] — first public version (unreleased)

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
