Name:           another-cad-viewer
Version:        1.0.0
Release:        1%{?dist}
Summary:        Offline 3D CAD viewer for STEP, IGES, BREP, STL, OBJ, GLTF, and 3MF

License:        GPL-3.0-or-later
URL:            https://github.com/legacy-craft/another-cad-viewer
Source0:        %{name}-%{version}.tar.gz
BuildArch:      noarch

Requires:       python3
Requires:       shared-mime-info
Requires:       hicolor-icon-theme

%description
Another CAD Viewer is an offline 3D CAD viewer powered by Three.js and
OpenCascade WebAssembly (occt-import-js), supporting STEP, IGES, BREP, STL,
OBJ, GLTF/GLB, and 3MF files with assembly part trees, cross-section planes,
exploded views, topological measurements, and binary STL/PNG export.

%prep
%setup -q

%build
# Prebuilt offline web bundle is shipped in viewer/ (or dist/ if built locally)

%install
make DESTDIR=%{buildroot} PREFIX=%{_prefix} install

%post
update-mime-database %{_datadir}/mime >/dev/null 2>&1 || :
update-desktop-database %{_datadir}/applications >/dev/null 2>&1 || :
gtk-update-icon-cache -q -t -f %{_datadir}/icons/hicolor >/dev/null 2>&1 || :

%postun
update-mime-database %{_datadir}/mime >/dev/null 2>&1 || :
update-desktop-database %{_datadir}/applications >/dev/null 2>&1 || :

%files
%license LICENSE
%{_bindir}/another-cad-viewer
%{_datadir}/another-cad-viewer/
%{_datadir}/applications/another-cad-viewer.desktop
%{_datadir}/mime/packages/another-cad-viewer.xml
%{_datadir}/icons/hicolor/scalable/apps/another-cad-viewer.svg
