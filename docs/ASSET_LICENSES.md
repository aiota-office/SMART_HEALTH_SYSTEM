# Asset licences

| Asset | Source | Licence |
|---|---|---|
| Procedural 3D body (`frontend/src/anatomy/ProceduralBody.tsx`) | Original work for this project | Project licence |
| App icon (`frontend/public/assets/icon.svg`) | Original work for this project | Project licence |
| Inter Variable font | `@fontsource-variable/inter` (bundled locally) | SIL Open Font License 1.1 |
| Lucide icons | `lucide-react` | ISC |
| Anatomy GLB (`frontend/public/models/anatomy.glb`) | **Not included** | — |

No third-party anatomy model has been downloaded or bundled. Candidate sources checked (not downloaded): NIH 3D
entries (licence varies per entry; some public domain), BodyParts3D (CC BY 4.0 per its attribution file, OBJ
format) and Z-Anatomy (CC BY-SA 4.0, .blend/FBX). Each needs conversion to GLB and the organ naming in
`frontend/public/models/README.md`. The procedural body is a simplified teaching
illustration and is labelled in the app as not anatomically accurate.

To add a model, use only public-domain or appropriately licensed assets (for example CC0 or CC BY with
attribution, or a purchased licence that permits redistribution in this application). Record the source URL,
author, licence and any attribution text in the table above before committing the file.
