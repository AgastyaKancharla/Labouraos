#!/bin/sh
# Puts the design back where the brief and the scripts look for it.
set -e
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p /home/claude/laboura /home/claude/blue-ref
cp -Rn "$here"/src "$here"/lang "$here"/legal "$here"/project "$here"/proto "$here"/fonts_src "$here"/*.py "$here"/*.json "$here"/SCREENS.md "$here"/BRIEF.md /home/claude/laboura/
cp -n "$here"/AGENT-BRIEF.md /home/claude/blue-brief.md
python3 - "$here/pictures" <<'P'
import glob, os, sys
from PIL import Image
for f in glob.glob(sys.argv[1] + '/*.webp'):
    Image.open(f).save('/home/claude/blue-ref/' + os.path.basename(f)[:-5] + '.png')
P
echo done
