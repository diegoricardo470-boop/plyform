# Contributing to Plyform

Thanks for wanting to help! Plyform grows with the people who use it. You can write in English or Spanish (puedes escribir en español).

## Ways to help

- **Report a bug:** open an issue with what you did, what you expected and what happened. Attach the model if you can, or a screenshot.
- **Suggest an idea:** open an issue and describe what you want to make and why.
- **Improve the code, the texts or the docs:** send a pull request (see below).
- **Share example models** that you have the right to share, with their license.

## Run it locally

There is no build step. Clone the repository, serve the folder with any static server and open it in the browser:

```bash
python -m http.server 8000
# open http://localhost:8000
```

## Sending a pull request

1. Fork the repository and create a branch with a short name, such as `fix-dxf-layers` or `ribs-technique`.
2. Keep each pull request focused on one change.
3. Test it by hand before sending it:
   - load the three examples (stone, vase, knot) with each technique;
   - select a slice, move it, undo and redo;
   - export SVG, DXF and STL;
   - check the browser console has no errors;
   - check both languages and both themes if you touched the interface.
4. Describe what changed and why. Screenshots help a lot for interface changes.

The maintainer (Diego Navarro) reviews every pull request and decides what is merged. Feedback is part of the process, not a rejection.

## Code style

- Plain JavaScript modules in `src/`, no frameworks and no build tools.
- Two spaces for indentation. Comments and names in English.
- Every interface text goes in `src/i18n.js`, **in both English and Spanish**.
- Keep the design principle: global settings only create the first proposal, and every slice can then be edited on its own without breaking the model.

## License of contributions

Plyform is licensed under the GNU GPL v3.0 or later. By sending a contribution, you agree that it is published under that same license, and you confirm that you have the right to share it. You keep the copyright of your own contribution, and your name stays in the project history.

## Be kind

Be respectful and patient with everyone. Harassment or insults are not accepted in issues, pull requests or discussions.
