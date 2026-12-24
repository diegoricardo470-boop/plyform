# Plyform

**Turn 3D models into parts you can laser-cut or 3D print, layer by layer.**
Free and open source. Runs in your browser, nothing to install.

[Leer en español](README.es.md) · [Try it online](https://diegoricardo470-boop.github.io/plyform/) · [License: GPL-3.0-or-later](LICENSE)

![Plyform: a stone model cut into a waffle grid, next to the nested sheets](docs/screenshot-waffle.png)

Plyform takes an STL or OBJ model and turns it into flat parts: stacked or twisted slices, waffle grids, ribs, radial slices or papercraft patterns. It nests the parts on sheets and exports files ready for a laser cutter or CNC router (SVG, DXF) or a 3D printer (STL). Unlike older tools, **every slice can be edited on its own** without breaking the model: move it, turn it, open a gap, hollow it or remove it.

It is a free alternative to discontinued tools such as Autodesk 123D Make and Slicer for Fusion 360. Plyform is an independent project and is not affiliated with Autodesk.

## Techniques

| Technique | What it makes | Status |
|---|---|---|
| **Stacked slices** | Parallel layers glued one on top of the other (in Z, X, Y or any tilted direction) | ✅ Available |
| **Twist** | Stacked slices where each layer turns a little more, so the object twists like a spiral | ✅ Available |
| **Waffle grid** | Two sets of vertical ribs with half slots that lock together without glue | ✅ Available |
| **Ribs and spine** | Ribs slotted on one to three central spines | ✅ Available |
| **Radial** | Slices arranged around a central axis, with optional rings | ✅ Available |
| **Slotted base** | A base plate with a slot for each rib | ✅ Available |
| **Unfolding (papercraft)** | Flat patterns with fold lines and numbered glue tabs, like Pepakura | ✅ Available |

## Features

- **Edit each slice:** drag it in 3D, use the move and rotate tool, or type exact values ("move 2 mm"). Shift-click and Ctrl-click select several slices at once.
- **Materials:** MDF, corrugated cardboard, chipboard, plywood, acrylic and 3D printing, each with its common thicknesses and laser kerf.
- **Laser, CNC router or 3D print:** each process has its own settings. Kerf for the laser; endmill diameter, clearance and dogbone or T-bone reliefs for the router; build plate and horizontal compensation for the printer.
- **Change the model before slicing:** cut it, flatten it or add a block or a cylinder. Your original file is never altered.
- **Mixed thicknesses:** repeat a pattern (for example 6 and 3 mm) or set the thickness of one slice.
- **Assembly helpers:** automatic dowel holes, scored glue guides that show where the next slice goes, and slots for the waffle grid.
- **Nesting:** parts are rotated to their best fit and small parts are placed inside the holes of bigger ones.
- **Export:** SVG and DXF with cut, score and engrave layers, or STL per print plate or per slice, all in one .zip.
- **Comfortable to use:** undo and redo, a command palette (Ctrl+K), diagnostics with one-click fixes, light and dark themes, English and Spanish.

## How to use it

1. **Model:** open an STL or OBJ file (or start from an example) and set its real size.
2. **Slicing:** choose the technique, the material and the thickness. Click any slice to adjust it.
3. **Assembly:** add dowels or glue guides, or set the slot clearance for the waffle grid.
4. **Sheets:** pick the sheet or printer bed size and download the files.

Direct links also work, for example `?example=vase&tech=waffle&lang=es`.

## Run it on your computer

Plyform is plain HTML and JavaScript modules, with no build step. Serve the folder with any static web server and open it in a browser:

```bash
git clone https://github.com/diegoricardo470-boop/plyform.git
cd plyform
python -m http.server 8000
# then open http://localhost:8000
```

The libraries (three.js and Clipper) are loaded from a CDN, so you need an internet connection.

## Project structure

```
index.html          page layout
src/styles.css      styles and themes
src/main.js         start-up, stages, command palette, keyboard, model loading
src/core.js         shared parameters, state, materials and techniques
src/i18n.js         interface texts in English and Spanish
src/geometry.js     polygon helpers (Clipper), mesh slicing, cutting frames
src/slicer.js       slices for each technique
src/unfold.js       papercraft unfolding
src/modifiers.js    cuts and blocks applied before slicing
src/nest.js         placing parts on sheets
src/export.js       SVG and DXF output
src/viewer.js       3D view, selection, move and rotate tools
src/actions.js      undo/redo, parameters, per-slice adjustments
src/panels.js       status bar, slice list, inspector, sheets, STL and .zip output
```

## Roadmap

- Nesting by real outline (not only by bounding box) to save more material.
- Calculation in the background, so big models never freeze the page.
- STEP and 3MF import.

Ideas and bug reports are welcome in [Issues](https://github.com/diegoricardo470-boop/plyform/issues).

## Contributing

Contributions are welcome: code, translations, example models, documentation or bug reports. Read [CONTRIBUTING.md](CONTRIBUTING.md) to get started.

## License and credits

Plyform was created by **Diego Navarro** (axia.di).

It is free software under the [GNU General Public License v3.0 or later](LICENSE). You can use, study, share and modify it. If you distribute a modified version, it must stay under the same license, keep the original author credit and use a different name. See [NOTICE](NOTICE) for the details.

Files you create with Plyform (SVG, DXF, STL) and the objects you make with them are yours. The license only covers the program.

Plyform uses three.js, three-mesh-bvh and three-bvh-csg (MIT License) and Clipper (Boost Software License 1.0).
