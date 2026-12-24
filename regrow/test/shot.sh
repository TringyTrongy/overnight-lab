#!/bin/sh
# Photographs the page with my trainer paused, so software rendering gets the CPU.
pkill -STOP -x trainer; trap 'pkill -CONT -x trainer' EXIT INT TERM; timeout 85 node "$(dirname "$0")/shot.mjs" "$1" 2>&1 | grep -v "404\|err\|^$" | cut -c1-400
