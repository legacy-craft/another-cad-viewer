# Another CAD Viewer

Fast, 100% offline 3D CAD viewer for Linux and the web, powered by **Three.js** and **OpenCascade WebAssembly** (`occt-import-js`).

![Another CAD Viewer](x.png)

## Supported Formats & Export Capabilities

### Read / Import
- **B-Rep CAD**: `.step`, `.stp`, `.iges`, `.igs`, `.brep` — parsed locally in a Web Worker via OpenCascade WASM (`occt-import-js`), preserving AP214 face colors and assembly hierarchy
- **Mesh & 3D Scenes**: `.stl`, `.obj`, `.gltf`, `.glb` (with bundled offline Draco decoder), `.3mf`

### Export / Conversion
- Primarily a **read-only inspection viewer** (no B-Rep geometry editing or STEP-to-STEP/IGES conversion)
- Includes **binary `.stl` export** (converts any loaded visible assembly/model — including STEP, IGES, BREP, OBJ, GLTF/GLB, or 3MF — into a tessellated binary STL mesh)
- Includes **PNG viewport snapshot** export

> **Note on Creo / STEP AP242 MBD**: `occt-import-js` imports 3D B-Rep geometry, face colors, and assembly structure normalized to millimeters (`mm`), but does **not** currently parse AP242 MBD/PMI annotations (GD&T, datums, or 3D PMI dimensions).

## Features

- **100% Offline**: Zero external CDNs, remote fonts, or network calls required at runtime
- **Topological Measurement**: Snap to **Faces** (planar/cylindrical centers, normals, hole diameters), **Edges** (midpoints & lengths), **Axes** (cylindrical centers & axial vector), **Vertices**, or **Auto** with live 3D highlights and `dX` / `dY` / `dZ` deltas
- **Live Display Units**: Instant conversion across `mm`, `cm`, `m`, and `in` for bounding boxes, section plane coordinates, and measurement overlays
- **Color Palettes**: Switch cleanly between **Nordic Frost** (default), **Arctic Paper**, and **Graphite Studio**
- **CAD Inspection**: B-Rep feature edges, wireframe overlay, X-Ray mode, CAD/metallic/clay/aluminum finishes, X/Y/Z cross-section cut plane, and exploded assembly view
- **Part Tree & Per-Part Colors**: Search, highlight, isolate, hide/show, double-click to focus, recolor individual parts or subassemblies via swatch pickers, or assign distinct colors automatically with **Auto-Color Parts**

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `F` | Fit model to view |
| `1` / `2` / `3` / `4` | Isometric / Front / Top / Right view |
| `M` | Toggle Measure tool |
| `E` | Toggle CAD feature edges |
| `W` | Toggle wireframe overlay |
| `H` | Collapse / expand bottom dock |
| `Esc` | Clear pending measurement / exit Measure tool |

## Automated GitHub Builds & Releases

The repository includes [`.github/workflows/release.yml`](.github/workflows/release.yml) to automatically:

1. Type-check (`npm run lint`) and build the offline web bundle on every push and pull request
2. Package `.deb` (Ubuntu/Debian), `.rpm` (Fedora container), and `.pkg.tar.zst` (Arch Linux container) artifacts
3. Publish all three Linux packages automatically to **GitHub Releases** whenever a version tag is pushed (e.g., `git tag v1.0.0 && git push origin v1.0.0`)

## Quick Install on Linux (System-Wide)

All runtime assets are prebuilt in `viewer/` — **Node.js / `npm` is not required** to install or package on Linux.

### Debian / Ubuntu / Linux Mint (`.deb`)

```bash
make deb
sudo apt install ./build/another-cad-viewer_1.0.0_all.deb
```

### Arch Linux (`.pkg.tar.zst`)

```bash
cd packaging/arch
makepkg -si
```

### Fedora / RHEL (`.rpm`)

```bash
sudo dnf install rpm-build
make rpm
sudo dnf install ./build/another-cad-viewer-1.0.0-1*.noarch.rpm
```

### Direct Makefile Install (Any Distro)

```bash
sudo make install
```

System paths installed:
- `/usr/bin/another-cad-viewer`
- `/usr/share/another-cad-viewer/`
- `/usr/share/applications/another-cad-viewer.desktop`
- `/usr/share/mime/packages/another-cad-viewer.xml`
- `/usr/share/icons/hicolor/scalable/apps/another-cad-viewer.svg`

## Publishing to the Arch User Repository (AUR)

AUR packaging templates are located in [`packaging/arch/aur/`](packaging/arch/aur/):

1. Push your repository to `https://github.com/legacy-craft/another-cad-viewer` and create a GitHub release tag (e.g., `v1.0.0`).
2. On an Arch Linux machine, inside your AUR package directory:
   ```bash
   updpkgsums
   makepkg --printsrcinfo > .SRCINFO
   ```
3. Commit `PKGBUILD` and `.SRCINFO` to your AUR git remote (`ssh://aur@aur.archlinux.org/another-cad-viewer.git`).

## Development (Optional)

```bash
npm install
npm run dev       # Dev server on http://localhost:3000
npm run lint      # TypeScript check (tsc --noEmit)
make build        # Rebuild dist/ and refresh clean viewer/ bundle
```

## Scope & Maintenance

Another CAD viewer is a personal "scratch your own itch" project built primarily for my own daily use on older hardware, and the current release already covers everything I need. I'm sharing it under GPLv3 in the hope that others find it useful too.

You are very welcome to share feedback, report bugs, or fork the repository to adapt it to your own workflow — just keep in mind that future updates and fixes will mainly follow my own day-to-day needs and available time rather than a public feature roadmap.

## License

Licensed under the **GNU General Public License v3.0 or later (GPLv3+)** — see [LICENSE](LICENSE) for full terms.
