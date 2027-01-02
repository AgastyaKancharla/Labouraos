#!/usr/bin/env python3
"""The styles of the approved design as React Native styles, with the same names as in the design.

    python3 customer/scripts/blue-css.py            every rule of laboura.css -> src/blue/css.gen.ts
    python3 customer/scripts/blue-css.py --prune    keeps only the names that src/blue really uses (before a release)

A rule `.app .now10 .line small{..}` becomes the name '.now10 .line small' (any '>' is a space). Left out on purpose: states
and drawn extras (:hover, ::before), @media and @container (small phones: see useFit), animations, and pictures in a background.
"""
import glob, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.environ.get('LABOURA_DESIGN', '/home/claude/laboura') + '/project/assets/laboura.css'
OUT = os.path.join(HERE, '..', 'src', 'blue', 'css.gen.ts')


def blocks(text):
    """(selector, body) of the top level; nested @ blocks are skipped."""
    i = 0
    while True:
        j = text.find('{', i)
        if j < 0:
            return
        head, depth, k = text[i:j].strip(), 1, j + 1
        while depth:
            depth += {'{': 1, '}': -1}.get(text[k], 0)
            k += 1
        if not head.startswith('@'):
            yield head, text[j + 1:k - 1]
        i = k


def split(text, sep=','):
    out, depth, now = [], 0, ''
    for ch in text:
        depth += {'(': 1, ')': -1}.get(ch, 0)
        if ch == sep and depth == 0:
            out.append(now.strip())
            now = ''
        else:
            now += ch
    return [x for x in out + [now.strip()] if x]


def num(v):
    v = v.strip()
    if re.fullmatch(r'-?0(px)?', v):
        return 0
    m = re.fullmatch(r'(-?[\d.]+)px', v)
    if m:
        f = float(m[1])
        return int(f) if f == int(f) else f
    if re.fullmatch(r'-?[\d.]+%', v) or v == 'auto':
        return v
    return None


def four(p):
    return p * 4 if len(p) == 1 else p * 2 if len(p) == 2 else [p[0], p[1], p[2], p[1]] if len(p) == 3 else p[:4]


def sides(v):
    p = [num(x) for x in v.split()]
    if not p or None in p:
        return None
    return four(p)


def colour(v):
    return re.fullmatch(r'#[0-9A-Fa-f]{3,8}|rgba?\([^)]*\)|transparent', v.strip()) is not None


def fix_gradient(v):
    """React Native reads only positions with a unit."""
    parts, out = split(v[v.index('(') + 1:-1]), []
    for p in parts:
        out.append(re.sub(r' 0(?= |$)', ' 0%', p))
    return v[:v.index('(') + 1] + ', '.join(out) + ')'


NAMES = {'flex-start': 'flex-start', 'flex-end': 'flex-end', 'center': 'center', 'stretch': 'stretch', 'baseline': 'baseline', 'space-between': 'space-between'}


def convert(body, vars_):
    st = {}
    for d in split(body, ';'):
        if ':' not in d or d.startswith('--'):
            continue
        k, v = (x.strip() for x in d.split(':', 1))
        v = re.sub(r'\s*!important', '', v)
        v = re.sub(r'var\((--[\w]+)(?:,[^()]*)?\)', lambda m: vars_.get(m[1], m[0]), v)
        if 'var(' in v or 'calc(' in v or 'clamp(' in v or 'max(' in v:
            continue
        cam = re.sub(r'-(\w)', lambda m: m[1].upper(), k)
        if k == 'display':
            if v in ('flex', 'inline-flex'):
                st.setdefault('flexDirection', 'row')
                if v == 'inline-flex':
                    st['alignSelf'] = 'flex-start'
            elif v == 'grid':
                st['flexDirection'] = 'row'
                st['flexWrap'] = 'wrap'
        elif k in ('flex-direction', 'flex-wrap', 'text-align', 'overflow', 'font-weight', 'font-style', 'opacity', 'z-index', 'object-fit', 'pointer-events'):
            if k == 'font-style' or k == 'pointer-events' or v in ('unset', 'inherit', 'initial', 'clip'):
                continue
            st[cam] = v if k not in ('opacity', 'z-index') else (float(v) if '.' in v else int(v))
            if k == 'overflow' and v == 'auto':
                st[cam] = 'scroll'
            if k == 'font-weight' and not v.isdigit():
                st.pop(cam)
        elif k in ('align-items', 'align-self', 'justify-content'):
            if v in NAMES:
                st[cam] = v
        elif k == 'flex':
            if v == 'none':
                st.update(flexGrow=0, flexShrink=0)
            elif v == '1':
                st['flex'] = 1
            else:
                p = v.split()
                if len(p) == 3 and num(p[2]) is not None:
                    st.update(flexGrow=int(p[0]), flexShrink=int(p[1]), flexBasis=num(p[2]))
        elif k == 'flex-shrink':
            st[cam] = int(v)
        elif k in ('padding', 'margin'):
            s = sides(v)
            if s:
                st.update({k + n: x for n, x in zip(('Top', 'Right', 'Bottom', 'Left'), s)})
        elif k in ('padding-block', 'margin-inline', 'padding-inline', 'margin-block'):
            s = sides(v)
            if s:
                a = ('Top', 'Bottom') if 'block' in k else ('Left', 'Right')
                st.update({k.split('-')[0] + a[0]: s[0], k.split('-')[0] + a[1]: s[1] if len(v.split()) > 1 else s[0]})
        elif k == 'inset':
            s = sides(v)
            if s:
                st.update(dict(zip(('top', 'right', 'bottom', 'left'), s)))
        elif re.fullmatch(r'(padding|margin)-(top|right|bottom|left)|top|right|bottom|left|width|height|(min|max)-(width|height)|gap|row-gap|column-gap', k):
            n = num(v.split()[0])
            if v == 'none':
                continue
            if n is not None:
                st[cam] = n
        elif k == 'position':
            st[k] = {'fixed': 'absolute', 'sticky': 'relative'}.get(v, v)
        elif k == 'border' or re.fullmatch(r'border-(top|right|bottom|left)', k):
            base = cam
            if v in ('0', 'none'):
                st[base + 'Width'] = 0
                continue
            for p in re.findall(r'rgba?\([^)]*\)|\S+', v):
                if num(p) is not None:
                    st[base + 'Width'] = num(p)
                elif p in ('solid', 'dashed', 'dotted'):
                    if p != 'solid':
                        st['borderStyle'] = p
                elif colour(p):
                    st[base + 'Color'] = p
        elif k in ('border-color', 'border-width'):
            if k == 'border-color' and colour(v):
                st[cam] = v
            elif k == 'border-width':
                s = sides(v)
                if s:
                    st.update({f'border{n}Width': x for n, x in zip(('Top', 'Right', 'Bottom', 'Left'), s)})
        elif re.fullmatch(r'border-(top|right|bottom|left)-(width|color)', k):
            st[cam] = num(v) if k.endswith('width') else v
        elif k == 'border-radius':
            if '/' in v or v == 'inherit':
                continue
            p = [num(x) for x in v.split()]
            if None in p:
                continue
            if len(p) == 1:
                st['borderRadius'] = p[0]
            else:
                p = four(p)
                st.update({f'border{n}Radius': x for n, x in zip(('TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'), p)})
        elif k in ('background', 'background-color'):
            layers = split(v)
            grads = [fix_gradient(x) for x in layers if re.match(r'(linear|radial)-gradient', x) and x.endswith(')')]
            if v in ('none', '0'):
                st['backgroundColor'] = 'transparent'
                st['backgroundImage'] = 'none'
            elif grads:
                st['backgroundImage'] = ', '.join(grads)
            elif colour(layers[-1]):
                st['backgroundColor'] = layers[-1]
                if len(layers) == 1 and k == 'background':
                    st['_solid'] = True
        elif k == 'color' and colour(v):
            st['color'] = v
        elif k == 'font-size' and num(v) is not None:
            st['fontSize'] = num(v)
        elif k == 'line-height':
            n = num(v) if v.endswith('px') else float(v) if re.fullmatch(r'[\d.]+', v) else None
            if n is not None:
                st['lineHeight'] = int(n) if n == int(n) else n
        elif k == 'letter-spacing' and num(v) is not None:
            st['letterSpacing'] = num(v)
        elif k == 'box-shadow':
            st['boxShadow'] = 'none' if v == 'none' else v.replace(' 0 0 0 ', ' 0px 0px 0px ')
        elif k == 'transform' and re.fullmatch(r'((rotate|translateX|translateY|scale|scaleX|scaleY|skewX)\([^)]*\)\s*)+', v):
            st['transform'] = v
    return st


TEXT = {'color', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'textAlign'}


def main():
    css = re.sub(r'/\*.*?\*/', '', open(SRC, encoding='utf8').read(), flags=re.S)
    css = re.sub(r'url\("?data:[^)]*\)', 'url(data)', css)
    rules = list(blocks(css))
    app = next(b for s, b in rules if s == '.app')
    vars_ = {m[0]: m[1].strip() for m in re.findall(r'(--\w+):((?:\([^)]*\)|[^;()])+)', app)}
    for k, v in list(vars_.items()):
        m = re.match(r'(--\w+):(.*?);', app[app.index(k + ':'):], re.S)
        vars_[k] = m[2].strip()
    book = {}
    for sel, body in rules:
        for s in split(sel):
            s = re.sub(r'\s*>\s*', ' ', s).strip()
            if s == '.app' or re.search(r'[:\[*+~]', s) or s.startswith('.wrapfit') or '.host' in s or '.measure' in s:
                continue
            s = re.sub(r'^\.app ', '', s)
            st = convert(body, vars_)
            old = book.setdefault(s, {})
            if st.pop('_solid', False):
                old.pop('backgroundImage', None)
            if 'borderRadius' in st:
                for n in ('TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'):
                    old.pop(f'border{n}Radius', None)
            if 'flex' in st:
                for n in ('flexGrow', 'flexShrink', 'flexBasis'):
                    old.pop(n, None)
            if 'flexGrow' in st:
                old.pop('flex', None)
            old.update(st)
    book = {k: v for k, v in book.items() if v}
    if '--prune' in sys.argv:
        code = ''.join(open(f, encoding='utf8').read() for f in glob.glob(os.path.join(HERE, '..', 'src', 'blue', '**', '*.ts*'), recursive=True) if not f.endswith('css.gen.ts'))
        used = set(re.findall(r"'([^'\n]+)'", code))
        book = {k: v for k, v in book.items() if k in used}
    lines = []
    for k in sorted(book):
        box = {a: b for a, b in book[k].items() if a not in TEXT}
        txt = {a: b for a, b in book[k].items() if a in TEXT}
        lines.append(f'  {json.dumps(k)}: [{json.dumps(box, ensure_ascii=False)}, {json.dumps(txt, ensure_ascii=False)}],')
    with open(OUT, 'w', encoding='utf8') as f:
        f.write('/* Made by customer/scripts/blue-css.py from the design (laboura.css). Do not edit by hand. */\n')
        f.write("import type { TextStyle, ViewStyle } from 'react-native';\n\n")
        f.write('/** [box, text] of every rule of the design, by its name in the design. */\nconst RULES = {\n' + '\n'.join(lines) + '\n} as const;\n\n')
        f.write('export type CssName = keyof typeof RULES;\nexport const CSS = RULES as unknown as Readonly<Record<CssName, readonly [ViewStyle, TextStyle]>>;\n')
    print(len(book), 'rules', os.path.getsize(OUT) // 1024, 'KB')


main()
