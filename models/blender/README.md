# Blender building assets

## C02 / 理想信念教育基地

- Editable source: `C02-xinnian.blend` (metres; local X right, Y up, +Z toward the main entrance).
- Web asset: `../../src/assets/models/C02-xinnian.glb` (8 material-grouped meshes).
- Geometry recipe: `../../tools/blender/build-xinnian.py`.
- Scene organization and optimized glTF export: `../../tools/blender/package-xinnian.py`.
- Rebuild both files on this workstation with `../../tools/blender/build-c02.ps1` (Blender 5.2.1 at `D:\moxing\blender.exe`).
- The `.blend` keeps named editable components under six architectural collections. Its inspection floor, camera and light are excluded from the GLB.
- Dimensions preserve the campus footprint and metre scale. Portal, floors, openings and concealed sides use clearly recorded visual estimates; the live page's image tiles were not embedded or transformed into geometry.
