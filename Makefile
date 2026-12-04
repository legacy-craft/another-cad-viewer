PREFIX ?= /usr
DESTDIR ?=
VERSION := 1.0.0

BUILD_SRC := $(if $(wildcard dist/index.html),dist,viewer)

.PHONY: all build install uninstall deb rpm arch

all:
	@echo "Targets: build, install, uninstall, deb, rpm, arch"

build:
	npm install
	npm run build
	rm -rf dist/assets/aistudio viewer
	mkdir -p viewer
	cp -r dist/* viewer/

install:
	@if [ ! -f "$(BUILD_SRC)/index.html" ]; then \
		echo "Error: neither dist/index.html nor viewer/index.html found. Run 'make build' first." >&2; \
		exit 1; \
	fi
	install -d "$(DESTDIR)$(PREFIX)/bin"
	install -m 0755 scripts/another-cad-viewer "$(DESTDIR)$(PREFIX)/bin/another-cad-viewer"
	install -d "$(DESTDIR)$(PREFIX)/share/another-cad-viewer"
	cp -r "$(BUILD_SRC)"/* "$(DESTDIR)$(PREFIX)/share/another-cad-viewer/"
	rm -rf "$(DESTDIR)$(PREFIX)/share/another-cad-viewer/assets/aistudio"
	install -d "$(DESTDIR)$(PREFIX)/share/applications"
	install -m 0644 packaging/linux/another-cad-viewer.desktop "$(DESTDIR)$(PREFIX)/share/applications/another-cad-viewer.desktop"
	install -d "$(DESTDIR)$(PREFIX)/share/mime/packages"
	install -m 0644 packaging/linux/another-cad-viewer.xml "$(DESTDIR)$(PREFIX)/share/mime/packages/another-cad-viewer.xml"
	install -d "$(DESTDIR)$(PREFIX)/share/icons/hicolor/scalable/apps"
	install -m 0644 packaging/linux/another-cad-viewer.svg "$(DESTDIR)$(PREFIX)/share/icons/hicolor/scalable/apps/another-cad-viewer.svg"
	@if [ -z "$(DESTDIR)" ]; then \
		command -v update-mime-database >/dev/null 2>&1 && update-mime-database "$(PREFIX)/share/mime" || true; \
		command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$(PREFIX)/share/applications" || true; \
		command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -q -t -f "$(PREFIX)/share/icons/hicolor" || true; \
	fi

uninstall:
	rm -f "$(DESTDIR)$(PREFIX)/bin/another-cad-viewer"
	rm -rf "$(DESTDIR)$(PREFIX)/share/another-cad-viewer"
	rm -f "$(DESTDIR)$(PREFIX)/share/applications/another-cad-viewer.desktop"
	rm -f "$(DESTDIR)$(PREFIX)/share/mime/packages/another-cad-viewer.xml"
	rm -f "$(DESTDIR)$(PREFIX)/share/icons/hicolor/scalable/apps/another-cad-viewer.svg"
	@if [ -z "$(DESTDIR)" ]; then \
		command -v update-mime-database >/dev/null 2>&1 && update-mime-database "$(PREFIX)/share/mime" || true; \
		command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$(PREFIX)/share/applications" || true; \
	fi

deb:
	bash packaging/debian/build-deb.sh

rpm:
	bash packaging/fedora/build-rpm.sh

arch:
	cd packaging/arch && makepkg -f
