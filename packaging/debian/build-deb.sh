#!/bin/bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
VERSION="1.0.0"
ARCH="all"
PKG_NAME="another-cad-viewer_${VERSION}_${ARCH}"
STAGE_DIR="$REPO_ROOT/build/deb/$PKG_NAME"
OUT_DEB="$REPO_ROOT/build/${PKG_NAME}.deb"

if ! command -v dpkg-deb >/dev/null 2>&1; then
  echo "Error: dpkg-deb not found. Install 'dpkg' on Debian/Ubuntu/Mint." >&2
  exit 1
fi

rm -rf "$STAGE_DIR"
mkdir -p "$STAGE_DIR/DEBIAN"

make -C "$REPO_ROOT" DESTDIR="$STAGE_DIR" PREFIX=/usr install
install -Dm644 "$REPO_ROOT/LICENSE" "$STAGE_DIR/usr/share/doc/another-cad-viewer/copyright"

INSTALLED_KB="$(du -sk "$STAGE_DIR/usr" | awk '{print $1}')"

cat > "$STAGE_DIR/DEBIAN/control" <<EOF
Package: another-cad-viewer
Version: $VERSION
Section: graphics
Priority: optional
Architecture: $ARCH
Installed-Size: $INSTALLED_KB
Depends: python3, shared-mime-info, hicolor-icon-theme
Recommends: google-chrome-stable | chromium | chromium-browser | firefox
Maintainer: Another CAD Viewer Maintainers <diego.brt.gnt@gmail.com>
Description: Offline 3D CAD viewer for STEP, IGES, BREP, STL, OBJ, GLTF, and 3MF
 Browser-based offline CAD viewer powered by Three.js and OpenCascade WebAssembly
 (occt-import-js) with assembly tree, section cuts, exploded views,
 topological snap measurements, and binary STL export.
EOF

cat > "$STAGE_DIR/DEBIAN/postinst" <<'EOF'
#!/bin/sh
set -e
if command -v update-mime-database >/dev/null 2>&1; then
  update-mime-database /usr/share/mime || true
fi
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database /usr/share/applications || true
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor || true
fi
EOF
chmod 0755 "$STAGE_DIR/DEBIAN/postinst"

cat > "$STAGE_DIR/DEBIAN/postrm" <<'EOF'
#!/bin/sh
set -e
if command -v update-mime-database >/dev/null 2>&1; then
  update-mime-database /usr/share/mime || true
fi
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database /usr/share/applications || true
fi
EOF
chmod 0755 "$STAGE_DIR/DEBIAN/postrm"

mkdir -p "$REPO_ROOT/build"
dpkg-deb --build --root-owner-group "$STAGE_DIR" "$OUT_DEB"
echo "Built Debian package: $OUT_DEB"
