#!/bin/sh
# tools/track-shots.sh [id ...]   Pictures of the circuits from the gallery, into shots/track.
cd "$(dirname "$0")/.." || exit 1
[ $# -eq 0 ] && set -- thistledown saltmarrow zafraan arvenna kestrelquay varnholt panimalai
for i in "$@"; do node tools/shot.mjs "dev/track-gallery.html?id=$i&h=${H:-620}" "shots/track/$i.png" --w "${W:-1240}" --h 1070; done
