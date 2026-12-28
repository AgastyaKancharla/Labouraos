import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { render, screen } from '@testing-library/react-native';
import ts from 'typescript';
import { BUSINESS_KIND_WORDS } from '../live/businessKinds';
import { Input, Txt } from '../ui';
import { formatDayIst } from './format';
import { asTyped, setV2Language, t2, t2In, t2Join, v2Speaks } from './index';
import { ML } from './more/ml';
import { TA } from './more/ta';
import { TE } from './more/te';
import { LINES, REVIEW_LINES } from './lines';
import { rich } from './rich';

const V2 = join(__dirname, '..');
const KEYS = new Set(LINES.map(([english]) => english));

// ------------------------------------------------------------ every visible sentence has a line

/** Files whose words a person can see: the connected screens, the shared building blocks and the strip on top. */
const FILES = [
  ...readdirSync(join(V2, 'live'))
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f))
    .map((f) => join(V2, 'live', f)),
  join(V2, 'ui.tsx'),
  join(V2, 'fit.tsx'),
  join(V2, '../../app/v2/_layout.tsx'),
];

/** Words that are never shown in another language, and why. */
const NOT_TRANSLATED = new Set([
  'Laboura', // the brand
  'Returning user', // a value in the address of the sign-in screen, not shown
  'Was registered by the team on a call before. Wants to use the app.', // a note for Laboura's agents, sent to the server
  'Says they joined on a call with another number. Wants to use the app.', // the same
  'xMidYMid slice', // how a drawing fits its box
  'DD/MM/YYYY',
  'i', // the round "i" mark
  // The sample build has no language, so its own words stay in English.
  'Not in this sample yet',
  'This button will work once the app is connected to Laboura.',
  'Sample data. Nothing is sent or paid. See all screens',
  'Sample data · nothing is sent or paid ·',
  'All screens',
  "The owner has to sign the agreement; the app account is not the owner's.", // a note for Laboura's agents
  'RF-…', // the shape of a partner code
]);

/** Template strings with English in them that are right as they are (the last one is a note for Laboura's team). */
const TEMPLATES_ALLOWED = new Set(['{} km', 'CIN {}', 'Help · {}', 'Says a warning is wrong{}']);

/** Notes that go to Laboura's team with a request for a call (LiveQ3InterviewIssues, LiveQ4Appeal). Nobody sees them in the app. */
const TEAM_NOTE = /^(URGENT, interview day: |Interview day: )|^(the shop was closed|told Laboura before|the business cancelled|ill or had an emergency|was there)$/;

/** Attributes and fields that hold names for the code, colours or drawings, never words for a person. */
const CODE_ATTRIBUTES = new Set(
  'testID key v variant tone size to keyboardType accessibilityRole behavior animationType keyboardShouldPersistTaps kind active topic side align on importantForAccessibility d bg color strokeLinecap strokeLinejoin fill pointerEvents style from flex wrap backTo'.split(' '),
);
const CODE_FIELDS = new Set('icon fontFamily queryKey to tone bg ink testID kind d value'.split(' '));

/** Looks like words for a person: a capital first letter, or more than one word. Not a colour, address, path or code. */
const looksLikeWords = (s: string) =>
  /[A-Za-z]{2,}/.test(s) &&
  (/ /.test(s) || /^[A-Z]/.test(s) || /…$/.test(s)) &&
  !/^(#|https?:|M ?-?\d)/.test(s) &&
  !/^[A-Z][A-Z0-9_]+$/.test(s) &&
  !/^[JBRQSXP]\d[a-z]?([A-Z]|$)/.test(s);

interface Found {
  words: { text: string; at: string }[];
  templates: { text: string; at: string }[];
}

function visibleIn(path: string): Found {
  const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: Found = { words: [], templates: [] };
  const at = (node: ts.Node) => `${path.split('/').pop()}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
  /** One small word given to t2 ("new", "photo") counts too; a value it is compared with does not. */
  const smallWords = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node) && /[A-Za-z]/.test(node.text) && !ts.isBinaryExpression(node.parent) && !ts.isElementAccessExpression(node.parent) && !ts.isCallExpression(node.parent.parent)) found.words.push({ text: node.text, at: at(node) });
    ts.forEachChild(node, smallWords);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isTypeNode(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) return;
    if (ts.isNewExpression(node) && node.expression.getText() === 'Error') return;
    if (ts.isJsxAttribute(node) && CODE_ATTRIBUTES.has(node.name.getText())) return;
    if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) && CODE_FIELDS.has(node.name.text)) {
      // `kind: 'How can we help you?'` is a title filed under the step called "kind", not a code.
      if (node.name.text !== 'kind' || !ts.isStringLiteral(node.initializer) || !/^[A-Z].* /.test(node.initializer.text)) return;
    }
    if (ts.isJsxText(node)) {
      const text = node.text.replace(/\s+/g, ' ').trim();
      if (/[A-Za-z]/.test(text)) found.words.push({ text, at: at(node) });
      return;
    }
    if (ts.isStringLiteralLike(node)) {
      if (ts.isPropertyAssignment(node.parent) && node.parent.name === node) return;
      const text = node.text.trim();
      if (looksLikeWords(text) || /\{\w+\}/.test(text)) found.words.push({ text, at: at(node) });
      return;
    }
    if (ts.isCallExpression(node) && ['t2', 't2Join', 'rich'].includes(node.expression.getText()) && node.arguments[0]) smallWords(node.arguments[0]);
    if (ts.isTemplateExpression(node)) {
      const text = [node.head.text, ...node.templateSpans.map((s) => s.literal.text)].join('{}');
      if (/[A-Za-z]{2,}/.test(text) && / |[A-Z]/.test(text)) found.templates.push({ text, at: at(node) });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const FOUND = FILES.map(visibleIn);

/** "5 km" and "3 people" are found as "{n} km" and "{n} people" (see t2In). */
const hasLine = (text: string) => KEYS.has(text) || KEYS.has(text.replace(/^\d+ (?=\D+$)/, '{n} '));

describe('the remade screens in Hindi and Kannada: every sentence has a line', () => {
  it('the scan sees the screens (it is not passing on nothing)', () => {
    const words = FOUND.flatMap((f) => f.words.map((w) => w.text));
    expect(FILES.length).toBeGreaterThan(35);
    expect(new Set(words).size).toBeGreaterThan(1000);
    for (const seen of ['When were you born?', 'Continue', 'Hello, {name}', 'Please wait…']) expect(words).toContain(seen);
  });

  it('every sentence written on a connected screen or in the building blocks is in src/v2/i18n/lines', () => {
    const missing = FOUND.flatMap((f) => f.words)
      .filter(({ text }) => !NOT_TRANSLATED.has(text) && !TEAM_NOTE.test(text) && !hasLine(text))
      .map(({ text, at }) => `${at} ${text}`);
    expect(missing).toEqual([]);
  });

  it('a sentence with a value in it is written t2("… {x} …", { x }), never as a template string', () => {
    const loose = FOUND.flatMap((f) => f.templates)
      .filter(({ text }) => !TEMPLATES_ALLOWED.has(text))
      .map(({ text, at }) => `${at} ${text}`);
    expect(loose).toEqual([]);
  });

  it('every kind of work and business the server lists has a line', () => {
    const server = join(V2, '../../../src/modules');
    const trades = [...readFileSync(join(server, 'trade/trade-catalogue.ts'), 'utf8').matchAll(/^\s+t\('([^']+)'/gm)].map((m) => m[1]!);
    const kinds = [...readFileSync(join(server, 'business/business-types.ts'), 'utf8').matchAll(/label: (?:'([^']+)'|"([^"]+)")/g)].map((m) => (m[1] ?? m[2])!);
    expect(trades.length).toBeGreaterThan(60);
    expect(kinds.length).toBeGreaterThan(80);
    expect([...trades, ...kinds].filter((name) => !KEYS.has(name))).toEqual([]);
    // A job card gets the server's code ("it_company"): each has a name of its own.
    const codes = [...readFileSync(join(server, 'business/business-types.ts'), 'utf8').matchAll(/value: '([^']+)', label/g)].map((m) => m[1]!);
    expect(codes.length).toBeGreaterThan(80);
    expect(codes.filter((code) => code !== 'other' && !KEYS.has(BUSINESS_KIND_WORDS[code] ?? ''))).toEqual([]);
  });
});

// ------------------------------------------------------------ the lines agree with each other

const marks = (text: string) => (text.match(/\{\w+\}|<\/?b>|\n/g) ?? []).sort().join(' ');
const numbers = (text: string) => (text.replace(/\{\w+\}/g, '').match(/\d+/g) ?? []).sort().join(' ');

/** Lines that are the same letters in every language. */
const SAME_EVERYWHERE = new Set(['Udyam (MSME)', 'UDYAM-KR-00-0000000', 'UDYAM-KR-03-0012345', 'UPI ID', 'Google Maps', 'IFSC', 'name@okaxis', 'HDFC0001234', 'HR', 'UPI', 'PIN code', '7 am', '3 pm', 'ID {code}', 'Laboura ID', 'Laboura ID {code}', '{n} of {total}', '{amount} + {percent}% GST', '{n} km', '{fee} + {gst} GST', '{what}, {date}']);

describe('the lines themselves', () => {
  it('no sentence is there twice, and none is empty', () => {
    const twice = LINES.map(([english]) => english).filter((english, i, all) => all.indexOf(english) !== i);
    expect(twice).toEqual([]);
    expect(LINES.filter((line) => line.length !== 3 || line.some((text) => text.trim() === ''))).toEqual([]);
  });

  it('the same {slots}, <b> marks and numbers in all three languages', () => {
    const wrong = LINES.filter(([en, hi, kn]) => marks(en) !== marks(hi) || marks(en) !== marks(kn) || numbers(en) !== numbers(hi) || numbers(en) !== numbers(kn)).map(([en]) => en);
    expect(wrong).toEqual([]);
  });

  it('Hindi is in Hindi letters and Kannada in Kannada letters', () => {
    const wrong = LINES.filter(([en]) => !SAME_EVERYWHERE.has(en)).filter(([, hi, kn]) => !/[\u0900-\u097F]/.test(hi) || /[\u0C80-\u0CFF]/.test(hi) || !/[\u0C80-\u0CFF]/.test(kn) || /[\u0900-\u0963\u0966-\u097F]/.test(kn));
    expect(wrong).toEqual([]);
  });

  it('₹ amounts, Laboura and WhatsApp are never changed', () => {
    for (const mark of ['₹', 'Laboura', 'WhatsApp', 'UPI', 'GST']) {
      expect(LINES.filter(([en, hi, kn]) => en.includes(mark) && !(hi.includes(mark) && kn.includes(mark))).map(([en]) => en)).toEqual([]);
    }
  });

  it('Telugu, Tamil and Malayalam: every sentence, the same {slots}, marks, numbers and names, in their own letters', () => {
    const own = [['te', TE, /[\u0C00-\u0C7F]/, /[\u0900-\u0963\u0966-\u0BFF\u0C80-\u0D7F]/], ['ta', TA, /[\u0B80-\u0BFF]/, /[\u0900-\u0963\u0966-\u0B7F\u0C00-\u0D7F]/], ['ml', ML, /[\u0D00-\u0D7F]/, /[\u0900-\u0963\u0966-\u0CFF]/]] as const;
    for (const [code, words, letters, others] of own) {
      const wrong = LINES.map(([en]) => en).filter((en) => {
        const line = words[en] ?? '';
        if (line.trim() === '' || marks(en) !== marks(line) || numbers(en) !== numbers(line) || others.test(line)) return true;
        if (['₹', 'Laboura', 'WhatsApp', 'UPI', 'GST'].some((name) => en.includes(name) && !line.includes(name))) return true;
        return en !== 'GST, {percent}%' && !SAME_EVERYWHERE.has(en) && line.replace(/\{\w+\}|[,\s]/g, '') !== '' && !letters.test(line);
      });
      expect([code, wrong]).toEqual([code, []]);
      expect([code, Object.keys(words).filter((en) => !KEYS.has(en))]).toEqual([code, []]);
    }
  });

  it('the review sheet for a native speaker (store/TRANSLATION-REVIEW.md) has exactly the lines of review.ts', () => {
    const cell = (text: string) => text.replace(/\n/g, ' / ').replace(/\|/g, '\\|');
    const rows = readFileSync(join(V2, '../../store/TRANSLATION-REVIEW.md'), 'utf8').split('\n').filter((row) => /^\| \d+ \|/.test(row));
    expect(rows).toEqual(REVIEW_LINES.map((line, i) => `| ${i + 1} | ${line.map(cell).join(' | ')} |`));
  });
});

// ------------------------------------------------------------ how it works

describe('t2 and the building blocks', () => {
  afterEach(() => setV2Language('en'));

  it('finds the sentence, fills its slots, and falls back to English', () => {
    expect(t2('Try again')).toBe('Try again');
    setV2Language('hi');
    expect(t2('Try again')).toBe('फिर कोशिश करें');
    expect(t2('Hello, {name}', { name: 'Meena' })).toBe('नमस्ते, Meena');
    expect(t2('A sentence nobody wrote a line for {n}', { n: 2 })).toBe('A sentence nobody wrote a line for 2');
    setV2Language('kn');
    expect(t2('Hello, {name}', { name: 'Meena' })).toBe('ನಮಸ್ಕಾರ, Meena');
    expect(t2('10 km')).toBe('10 ಕಿ.ಮೀ');
    expect(t2Join(['permission', null, 'photo'])).toBe('ಸಮ್ಮತಿ, ಫೋಟೋ');
    for (const own of ['te', 'ta', 'ml'] as const) {
      setV2Language(own);
      expect(t2('Hello, {name}', { name: 'Meena' })).toMatch(/Meena/);
      expect(t2('Hello, {name}', { name: 'Meena' })).not.toBe('Hello, Meena');
      expect(t2('A sentence nobody wrote a line for {n}', { n: 2 })).toBe('A sentence nobody wrote a line for 2');
      expect(t2('constructor')).toBe('constructor');
    }
    expect(t2In('hi', 'Continue')).toBe('आगे बढ़ें');
    expect(['en', 'hi', 'kn', 'te', 'ta', 'ml'].filter((l) => v2Speaks(l as 'en'))).toEqual(['en', 'hi', 'kn', 'te', 'ta', 'ml']);
  });

  it('a value put into a slot is never translated or read as a slot', () => {
    setV2Language('hi');
    expect(t2('Hello, {name}', { name: '{name}' })).toBe('नमस्ते, {name}');
    expect(t2('Hello, {name}', { name: 'Continue' })).toBe('नमस्ते, Continue');
  });

  it('days and months are in the language; numbers and AM/PM stay', () => {
    expect(formatDayIst('2026-12-28T05:30:00.000Z')).toBe('Mon 28 Dec');
    setV2Language('hi');
    expect(formatDayIst('2026-12-28T05:30:00.000Z')).toBe('सोम 28 दिसंबर');
    setV2Language('kn');
    expect(formatDayIst('2026-12-28T05:30:00.000Z')).toBe('ಸೋಮ 28 ಡಿಸೆಂಬರ್');
  });

  it('the blocks translate the words they are given, never what a person typed', async () => {
    setV2Language('kn');
    await render(
      <>
        <Txt testID="plain">Try again</Txt>
        <Txt testID="name">{asTyped('Bakery')}</Txt>
        <Txt testID="bold">{rich('You stay in <b>{area}</b>', { area: 'BTM Layout' })}</Txt>
        <Input label="Your name" value="Continue" onChangeText={() => undefined} testID="typed" />
      </>,
    );
    expect(screen.getByTestId('plain')).toHaveTextContent('ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ');
    // A shop called "Bakery" keeps its name.
    expect(screen.getByTestId('name')).toHaveTextContent(/Bakery/);
    expect(screen.getByTestId('bold')).toHaveTextContent('ನೀವು BTM Layout ನಲ್ಲಿ ಇರುತ್ತೀರಿ');
    expect(screen.getByText('BTM Layout')).toBeTruthy();
    expect(screen.getByLabelText('ನಿಮ್ಮ ಹೆಸರು').props.value).toBe('Continue');
  });
});
