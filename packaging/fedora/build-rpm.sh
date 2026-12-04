#!/bin/bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
VERSION="1.0.0"
RPM_TOP="$REPO_ROOT/build/rpmbuild"

if ! command -v rpmbuild >/dev/null 2>&1; then
  echo "Error: rpmbuild not found. Install 'rpm-build' on Fedora (sudo dnf install rpm-build)." >&2
  exit 1
fi

rm -rf "$RPM_TOP"
mkdir -p "$RPM_TOP"/{BUILD,RPMS,SOURCES,SPECS,SRPMS}

TARBALL="$RPM_TOP/SOURCES/another-cad-viewer-${VERSION}.tar.gz"
tar --exclude='./node_modules' \
    --exclude='./.git' \
    --exclude='./build' \
    --exclude='./dist' \
    --exclude='./public/assets/aistudio' \
    --exclude='./viewer/assets/aistudio' \
    --transform="s,^\.,another-cad-viewer-${VERSION}," \
    -czf "$TARBALL" -C "$REPO_ROOT" .

cp "$SCRIPT_DIR/another-cad-viewer.spec" "$RPM_TOP/SPECS/another-cad-viewer.spec"
rpmbuild --define "_topdir $RPM_TOP" -bb "$RPM_TOP/SPECS/another-cad-viewer.spec"

mkdir -p "$REPO_ROOT/build"
find "$RPM_TOP/RPMS" -name '*.rpm' -exec cp -f {} "$REPO_ROOT/build/" \;
echo "Built RPM package(s) in $REPO_ROOT/build/"
