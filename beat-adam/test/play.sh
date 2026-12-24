#!/bin/sh
pkill -STOP -x trainer; trap 'pkill -CONT -x trainer' EXIT INT TERM; timeout 90 node "$(dirname "$0")/play.mjs" "$1" 2>&1 | grep -v 'err\]' | cut -c1-600 | head -40
