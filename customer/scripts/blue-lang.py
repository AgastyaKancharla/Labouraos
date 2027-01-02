#!/usr/bin/env python3
"""The approved words in six languages -> src/blue/i18n/lines/<language>.ts (the same place in each list is the same line).

    python3 customer/scripts/blue-lang.py

Lines that are not in the approved files are written by hand in src/blue/i18n/extra/, never in the made files.
"""
import json, os

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.environ.get('LABOURA_DESIGN', '/home/claude/laboura') + '/lang/'
OUT = os.path.join(HERE, '..', 'src', 'blue', 'i18n', 'lines')
L = ['en', 'kn', 'hi', 'te', 'ta', 'ml']
D = {l: [x.strip() for x in open(f'{SRC}{l}.txt', encoding='utf8')] for l in L}
assert len({len(v) for v in D.values()}) == 1, 'the files have different lengths'
heads = [i for i, x in enumerate(D['en']) if x.startswith('# ')]
for l in L:
    assert [i for i, x in enumerate(D[l]) if x.startswith('# ')] == heads, l
keep = [i for i, x in enumerate(D['en']) if i not in heads and x]
os.makedirs(OUT, exist_ok=True)
for l in L:
    with open(f'{OUT}/{l}.ts', 'w', encoding='utf8') as f:
        f.write('/* Made by customer/scripts/blue-lang.py from the approved words. Do not edit by hand. */\n')
        f.write(f'export const {l}: readonly string[] = [\n' + ''.join('  ' + json.dumps(D[l][i], ensure_ascii=False) + ',\n' for i in keep) + '];\n')
print(len(keep), 'lines in', len(L), 'languages')
