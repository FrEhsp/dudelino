#!/bin/bash
# Macht aus dem fertigen Debian-Paket eins für Fedora (rpm) und eins für Arch (pkg.tar.zst).
#
#   pakete-fedora-arch.sh dudelino_<version>_amd64.deb [ZIELORDNER]
#
# Braucht dpkg-deb, rpmbuild (Paket rpm), bsdtar (libarchive-tools) und zstd. Der Inhalt ist derselbe wie im deb; nur
# paketart sagt den Updates, welches Paket sie laden und womit sie es installieren (paket-update/…/update-einspielen).
set -euo pipefail
deb=$(realpath "$1"); ziel=$(realpath "${2:-.}")
v=$(dpkg-deb -f "$deb" Version)
arbeit=$(mktemp -d); trap 'rm -rf "$arbeit"' EXIT
baum=$arbeit/baum
dpkg-deb -x "$deb" "$baum"
chmod -R u+rwX,go+rX,go-w "$baum"
kurz='Programm für die TonUINO-Box'
lang='SD-Karte einrichten, NFC-Karten beschreiben und Sticker drucken.'
seite=https://github.com/FrEhsp/dudelino
zeit=$(stat -c %Y "$deb")

echo '== Fedora =='
echo rpm > "$baum/usr/lib/dudelino/paketart"
cat > "$arbeit/dudelino.spec" <<EOF
Name: dudelino
Version: $v
Release: 1
Summary: $kurz
License: GPL-3.0-or-later
URL: $seite
AutoReqProv: no
Requires: gjs, gtk4, libadwaita >= 1.5, libsoup3, webkit2gtk4.1, gtk3, alsa-lib, systemd-libs, libgudev, librsvg2, hicolor-icon-theme
Requires: pcsc-lite, pcsc-lite-libs, pcsc-lite-ccid, pulseaudio-utils, polkit, openssl, util-linux-core
Requires: gstreamer1-plugins-base, gstreamer1-plugins-good
Recommends: gstreamer1-plugin-libav, webp-pixbuf-loader, webkitgtk6.0
%global __os_install_post %{nil}
%global debug_package %{nil}
%global _build_id_links none
%description
$lang
%install
cp -a $baum/. %{buildroot}/
%files
%defattr(-,root,root,-)
/usr/bin/*
/usr/lib/dudelino
/usr/share/applications/*
/usr/share/polkit-1/actions/*
/usr/share/icons/hicolor/*/apps/*
/usr/share/doc/dudelino
EOF
SOURCE_DATE_EPOCH=$zeit rpmbuild -bb --quiet --target x86_64 --define "_topdir $arbeit/rpm" --define '_binary_payload w19.zstdio' --define '_buildhost dudelino' "$arbeit/dudelino.spec"
cp "$arbeit"/rpm/RPMS/x86_64/dudelino-*.rpm "$ziel/Dudelino-Fedora.rpm"

echo '== Arch =='
echo arch > "$baum/usr/lib/dudelino/paketart"
cat > "$baum/.PKGINFO" <<EOF
pkgname = dudelino
pkgbase = dudelino
xdata = pkgtype=pkg
pkgver = $v-1
pkgdesc = $kurz
url = $seite
builddate = $zeit
packager = Dudelino <dudelino@dudelino.invalid>
size = $(du -sb "$baum" | cut -f1)
arch = x86_64
license = GPL-3.0-or-later
$(printf 'depend = %s\n' gjs gtk4 libadwaita libsoup3 webkit2gtk-4.1 gtk3 alsa-lib systemd-libs libgudev librsvg hicolor-icon-theme pcsclite ccid libpulse polkit openssl util-linux gst-plugins-base gst-plugins-good)
optdepend = gst-libav: weitere Audioformate anhören
optdepend = webp-pixbuf-loader: Cover als WebP
optdepend = webkitgtk-6.0: Player der ARD in der App statt im Browser
EOF
# Arch schaltet Dienste nie selbst ein; ohne diesen findet Dudelino keinen NFC-Leser.
cat > "$baum/.INSTALL" <<'EOF'
post_install() {
  echo 'NFC-Leser am PC: sudo systemctl enable --now pcscd.socket'
}
EOF
( cd "$baum"
  LANG=C bsdtar -czf .MTREE --format=mtree --options='!all,use-set,type,uid,gid,mode,time,size,sha256,link' --uid 0 --gid 0 .PKGINFO .INSTALL usr
  LANG=C bsdtar -cf - --uid 0 --gid 0 --uname root --gname root .PKGINFO .INSTALL .MTREE usr | zstd -q -19 -T0 -o "$ziel/Dudelino-Arch.pkg.tar.zst" -f )
ls -l "$ziel"/Dudelino-Fedora.rpm "$ziel"/Dudelino-Arch.pkg.tar.zst
