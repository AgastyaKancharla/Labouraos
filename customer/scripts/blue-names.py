#!/usr/bin/env python3
"""The names of all screens (SCREENS.md, and the PIN pages) -> src/blue/names.ts, and the line icons (build.py) -> src/blue/ui/icons.ts.

    python3 customer/scripts/blue-names.py
"""
import os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
DESIGN = os.environ.get('LABOURA_DESIGN', '/home/claude/laboura')
BLUE = os.path.join(HERE, '..', 'src', 'blue')
rows = re.findall(r'^(Main|[A-Z]\d{2}[a-z]?-[A-Za-z0-9]+) \| ([^|]+?) \|', open(DESIGN + '/SCREENS.md', encoding='utf8').read(), re.M)
# Not in the approved design: the PIN pages, for as long as the server signs people in with a PIN (config.signInMode).
MORE = [('S05p-MakePin', 'Make a 4-digit PIN'), ('S05q-TypePin', 'Type your PIN'), ('S05r-Locked', 'Too many wrong PINs')]
at = next(i for i, r in enumerate(rows) if r[0].startswith('S06'))
rows[at:at] = MORE
with open(BLUE + '/names.ts', 'w', encoding='utf8') as f:
    f.write('/* Made by customer/scripts/blue-names.py from SCREENS.md. Do not edit by hand. */\n\n')
    f.write('/** Every screen of the approved design and what it is. The name is also its address: /b/J20-Pay499 */\nexport const SCREEN_TITLES = {\n')
    f.write(''.join(f"  '{n}': {t.strip()!r},\n" if "'" not in t else f"  '{n}': \"{t.strip()}\",\n" for n, t in rows))
    f.write('} as const;\n\nexport type ScreenName = keyof typeof SCREEN_TITLES;\n\n')
    f.write("export function isScreenName(name: unknown): name is ScreenName {\n  return typeof name === 'string' && Object.prototype.hasOwnProperty.call(SCREEN_TITLES, name);\n}\n")
src = open(DESIGN + '/build.py', encoding='utf8').read()
scope = {}
exec(src[src.index('I={'):src.index('\nFILLED=')], scope)
with open(BLUE + '/ui/icons.ts', 'w', encoding='utf8') as f:
    f.write('/* Made by customer/scripts/blue-names.py from the design (build.py). Do not edit by hand. */\n\n/** 24-point line icons: one path each. */\nexport const ICONS = {\n')
    f.write(''.join(f"  '{k}': '{v}',\n" for k, v in scope['I'].items()))
    f.write('} as const;\n\nexport type IconName = keyof typeof ICONS;\n')
print(len(rows), 'screens,', len(scope['I']), 'icons')
