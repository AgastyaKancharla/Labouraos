import { useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { TextInput, View, type KeyboardTypeOptions, type StyleProp, type TextInputProps, type ViewStyle } from 'react-native';
import { box } from '../css';
import { fontFor } from '../fonts';
import { t } from '../i18n';
import { C, G } from '../theme';
import { Btn } from './buttons';
import { Grid, Row } from './cards';
import { useFit } from './context';
import { Sheet } from './feedback';
import { Icon, type IconName } from './marks';
import { Tap } from './Tap';
import { Txt } from './Txt';

/** A question with its box: `<Field label="Full name" hint="(as on your ID)" error={bad && 'Type your name'}>`. */
export function Field({ label, hint, error, style, children }: { label: string; hint?: string; error?: string | false | null; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const fit = useFit();
  return (
    <View style={[{ gap: fit ? 5 : 7 }, style]}>
      <Txt style={{ fontSize: 15, fontWeight: '700' }}>
        <Txt>{label}</Txt>
        {hint ? <Txt style={{ fontSize: 13, fontWeight: '600', color: C.soft }}> {t(hint)}</Txt> : null}
      </Txt>
      {children}
      {error ? <Wrong>{error}</Wrong> : null}
    </View>
  );
}

/** What is wrong with an answer, in red under its box. */
export function Wrong({ raw, children }: { raw?: boolean; children: string }) {
  return (
    <Txt raw={raw} accessibilityLiveRegion="polite" style={{ fontSize: 13.5, fontWeight: '700', color: C.bad }}>
      {children}
    </Txt>
  );
}

interface InputProps {
  value: string;
  onChange: (text: string) => void;
  /** For a screen reader, when there is no Field around it. */
  label: string;
  icon?: IconName;
  /** Before the words: "+91". */
  before?: ReactNode;
  after?: ReactNode;
  placeholder?: string;
  keyboard?: KeyboardTypeOptions;
  max?: number;
  error?: boolean;
  lines?: number;
  autoFocus?: boolean;
  onDone?: () => void;
  /** The phone's own help: 'tel', 'name'… */
  fill?: TextInputProps['autoComplete'];
  caps?: TextInputProps['autoCapitalize'];
  /** Pale box for searching. */
  search?: boolean;
  editable?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** A box to type in. `lines={4}` makes it tall. */
export function Input({ value, onChange, label, icon, before, after, placeholder, keyboard, max, error = false, lines = 1, autoFocus, onDone, fill, caps, search = false, editable = true, style, testID }: InputProps) {
  const fit = useFit();
  const many = lines > 1;
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  return (
    <View
      style={[
        box(search ? '.search' : '.inp'),
        many ? { height: 'auto', minHeight: 38 + lines * 22, alignItems: 'flex-start', paddingVertical: 12 } : { height: search ? 52 : [54, 48, 45, 45][fit] },
        error ? { borderColor: C.bad, backgroundColor: '#FFF8F8' } : null,
        style,
      ]}
    >
      {icon ? <Icon n={icon} size={21} color={search ? C.soft : C.royal} /> : null}
      {before}
      <TextInput
        ref={input}
        value={value}
        onChangeText={onChange}
        accessibilityLabel={t(label)}
        placeholder={placeholder ? t(placeholder) : undefined}
        placeholderTextColor="#5F6D8A"
        keyboardType={keyboard}
        maxLength={max}
        multiline={many}
        autoFocus={autoFocus}
        autoComplete={fill}
        autoCapitalize={caps}
        editable={editable}
        onSubmitEditing={onDone}
        returnKeyType={search ? 'search' : 'done'}
        maxFontSizeMultiplier={1.15}
        testID={testID}
        style={[{ flex: 1, minWidth: 0, alignSelf: 'stretch', padding: 0, fontFamily: fontFor('latin', search || many ? 500 : 700), fontSize: 16, color: C.ink, outlineWidth: 0 }, many ? { textAlignVertical: 'top', lineHeight: 22 } : null]}
      />
      {after}
    </View>
  );
}

/** Boxes for the WhatsApp code; the phone may fill it in by itself. `length={4} secret label="Your PIN"`: a PIN, shown as dots. */
export function Otp({ value, onChange, length = 6, error = false, onFull, autoFocus = true, secret = false, label = 'Type the code', testID = 'otp' }: { value: string; onChange: (code: string) => void; length?: number; error?: boolean; onFull?: (code: string) => void; autoFocus?: boolean; secret?: boolean; label?: string; testID?: string }) {
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [active, setActive] = useState(false);
  return (
    <View>
      <View style={{ flexDirection: 'row', gap: 8 }} pointerEvents="none" aria-hidden>
        {Array.from({ length }, (_, i) => {
          const now = active && i === Math.min(value.length, length - 1);
          return (
            <View key={i} style={{ flex: 1, height: 58, borderRadius: 14, borderWidth: now ? 2 : 1.5, borderColor: error ? C.bad : now ? C.royal : C.edge, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' }}>
              <Txt raw exact style={{ fontSize: 24, fontWeight: '800', lineHeight: 1.3, color: error ? C.bad : C.ink }}>
                {value[i] ? (secret ? '•' : value[i]) : ''}
              </Txt>
            </View>
          );
        })}
      </View>
      <TextInput
        ref={input}
        value={value}
        onChangeText={(text) => {
          const code = text.replace(/\D/g, '').slice(0, length);
          onChange(code);
          if (code.length === length && code !== value) onFull?.(code);
        }}
        onFocus={() => setActive(true)}
        onBlur={() => setActive(false)}
        autoFocus={autoFocus}
        keyboardType="number-pad"
        autoComplete={secret ? 'off' : 'sms-otp'}
        textContentType={secret ? 'none' : 'oneTimeCode'}
        secureTextEntry={secret}
        maxLength={length}
        caretHidden
        accessibilityLabel={t(label)}
        testID={testID}
        // Over the boxes and not seen: a tap anywhere on them opens the keyboard.
        style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, opacity: 0.011, fontSize: 24, color: 'transparent', outlineWidth: 0 }}
      />
    </View>
  );
}

/** The box of a tick. Use `Tick` for a whole row. */
export function TickBox({ on, miss = false, size = 30 }: { on: boolean; miss?: boolean; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 3, borderWidth: 2, borderColor: miss ? C.bad : on ? C.royal : '#9FB1D3', backgroundColor: on ? C.royal : C.white, alignItems: 'center', justifyContent: 'center', flexShrink: 0, boxShadow: miss ? `0px 0px 0px 4px ${C.badBg}` : 'none' }}>
      {on ? <Icon n="check" size={size * 0.62} color={C.white} sw={2.6} /> : null}
    </View>
  );
}

/**
 * A yes that the person gives by a tap. NEVER start it with `true` (owner's rule and the law): the state begins as false.
 * `miss`: it is needed and was left out, so it turns red.
 */
export function Tick({ on, onChange, title, sub, miss = false, framed = false, style, testID }: { on: boolean; onChange: (on: boolean) => void; title: string; sub?: string; miss?: boolean; framed?: boolean; style?: StyleProp<ViewStyle>; testID?: string }) {
  return (
    <Tap role="checkbox" on={on} onPress={() => onChange(!on)} testID={testID} style={[{ flexDirection: 'row', alignItems: 'center', gap: 13, minHeight: 58, paddingVertical: 8 }, framed ? { paddingHorizontal: 13, borderRadius: 16, borderWidth: 1.5, borderColor: miss ? C.bad : '#D3DEF2', backgroundColor: C.white } : null, style]}>
      <TickBox on={on} miss={miss} />
      <View style={{ flex: 1 }}>
        <Txt style={{ fontSize: 15.5, fontWeight: '800', lineHeight: 1.28, color: C.navy }}>{title}</Txt>
        {sub ? <Txt style={{ fontSize: 13, fontWeight: '600', lineHeight: 1.35, color: C.soft }}>{sub}</Txt> : null}
      </View>
    </Tap>
  );
}

/** The circle of a choice of one. */
export function Radio({ on }: { on: boolean }) {
  return <View style={{ width: 26, height: 26, borderRadius: 13, borderWidth: on ? 8 : 2, borderColor: on ? C.royal : '#9FB1D3', backgroundColor: C.white, flexShrink: 0 }} />;
}

/** On or off at once (alerts). For a consent use Tick. */
export function Switch({ on, onChange, label, disabled, testID }: { on: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean; testID?: string }) {
  return (
    <Tap role="switch" on={on} label={label} disabled={disabled} onPress={() => onChange(!on)} hitSlop={8} testID={testID} style={{ width: 52, height: 32, borderRadius: 16, padding: 3, backgroundColor: on ? C.royal : '#C3CDE0', alignItems: on ? 'flex-end' : 'flex-start', opacity: disabled ? 0.5 : 1 }}>
      <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: C.white }} />
    </Tap>
  );
}

/** One choice in a row of choices: `<Chip on={shift === 'day'} onPress={…}>Day</Chip>`. */
export function Chip({ on = false, icon, raw, onPress, square = false, style, testID, children }: { on?: boolean; icon?: IconName; raw?: boolean; onPress?: () => void; square?: boolean; style?: StyleProp<ViewStyle>; testID?: string; children: ReactNode }) {
  const fit = useFit();
  return (
    <Tap on={on} onPress={onPress} hitSlop={4} testID={testID} style={[box('.chip'), { height: 'auto', minHeight: square ? [50, 48, 45, 45][fit] : 44, paddingVertical: 4, justifyContent: 'center' }, square ? { borderRadius: 16, paddingHorizontal: 6 } : null, on ? { backgroundColor: C.royal, borderColor: C.royal } : null, style]}>
      {icon ? <Icon n={icon} size={18} color={on ? C.white : C.ink} /> : null}
      <Txt raw={raw} center lines={2} style={{ fontSize: 15, lineHeight: 1.25, fontWeight: '700', color: on ? C.white : C.ink }}>
        {children}
      </Txt>
    </Tap>
  );
}

export interface Option<T extends string = string> {
  value: T;
  label: string;
  icon?: IconName;
  sub?: string;
  /** A name that is not translated. */
  raw?: boolean;
}

/** Two to four choices in one bar. `pale`: on a white card. */
export function Seg<T extends string>({ options, value, onChange, pale = false, testID }: { options: readonly Option<T>[]; value: T | null; onChange: (value: T) => void; pale?: boolean; testID?: string }) {
  return (
    <View testID={testID} accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: 4, padding: 4, borderRadius: 18, backgroundColor: pale ? C.box : C.white, boxShadow: pale ? 'none' : '0px 10px 24px -12px rgba(7,27,77,.5)' }}>
      {options.map((option) => {
        const on = option.value === value;
        return (
          <Tap key={option.value} role="radio" on={on} onPress={() => onChange(option.value)} hitSlop={2} style={{ flex: 1, minHeight: pale ? 42 : 46, paddingHorizontal: 4, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: on ? C.royal : 'transparent' }}>
            {option.icon ? <Icon n={option.icon} size={18} color={on ? C.white : C.ink} /> : null}
            <Txt raw={option.raw} center lines={2} style={{ fontSize: 15, lineHeight: 1.25, fontWeight: '700', color: on ? C.white : C.ink }}>
              {option.label}
            </Txt>
          </Tap>
        );
      })}
    </View>
  );
}

/** A big square choice with an icon (kinds of work, kinds of business). Put several in a `<Grid cols={3} gap={8}>`. */
export function TileBtn({ on = false, icon, title, sub, raw, big = false, onPress, testID }: { on?: boolean; icon?: IconName; title: string; sub?: string; raw?: boolean; big?: boolean; onPress?: () => void; testID?: string }) {
  const fit = useFit();
  const ic = big ? 46 : [40, 34, 30, 26][fit];
  return (
    <Tap on={on} onPress={onPress} testID={testID} style={{ flexGrow: 1, minHeight: big ? [132, 132, 104, 104][fit] : [78, 66, 59, 54][fit], paddingVertical: 6, paddingHorizontal: 3, gap: fit === 3 ? 1 : 4, borderRadius: big ? 20 : 18, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F2F5FB', ...(on ? { backgroundImage: G.tile, boxShadow: '0px 16px 26px -14px rgba(11,79,216,.9)' } : null) }}>
      {icon ? (
        <View style={{ width: ic, height: ic, borderRadius: ic * 0.35, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' }}>
          <Icon n={icon} size={Math.min(26, ic * 0.62)} color={C.royal} />
        </View>
      ) : null}
      <Txt raw={raw} center lines={2} style={{ fontSize: big ? 17 : 13.5, fontWeight: big ? '800' : '700', lineHeight: 1.2, letterSpacing: -0.2, color: on ? C.white : C.navy }}>
        {title}
      </Txt>
      {sub ? (
        <Txt raw={raw} center style={{ fontSize: 13, lineHeight: 1.3, color: on ? C.onBlue : C.soft }}>
          {sub}
        </Txt>
      ) : null}
    </Tap>
  );
}

interface SelectProps<T extends string> {
  label: string;
  value: T | null;
  options: readonly Option<T>[];
  onChange: (value: T) => void;
  placeholder?: string;
  icon?: IconName;
  /** A box to search in; by itself when there are more than 8. */
  search?: boolean;
  error?: boolean;
  testID?: string;
}

/** A box that opens a list from the bottom, with a search when it is long. */
export function Select<T extends string>({ label, value, options, onChange, placeholder = 'Choose one', icon, search, error = false, testID }: SelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState('');
  const fit = useFit();
  const picked = options.find((option) => option.value === value);
  const withSearch = search ?? options.length > 8;
  const q = words.trim().toLowerCase();
  const shown = q ? options.filter((o) => `${o.label} ${o.raw ? '' : t(o.label)} ${o.sub ?? ''}`.toLowerCase().includes(q)) : options;
  const close = () => {
    setOpen(false);
    setWords('');
  };
  return (
    <>
      <Tap onPress={() => setOpen(true)} testID={testID} style={[box('.inp'), { height: [54, 48, 45, 45][fit] }, error ? { borderColor: C.bad, backgroundColor: '#FFF8F8' } : null]}>
        {icon ? <Icon n={icon} size={21} color={C.royal} /> : null}
        <Txt raw={picked?.raw} lines={1} style={{ flex: 1, fontWeight: picked ? '700' : '500', color: picked ? C.ink : '#5F6D8A' }}>
          {picked?.label ?? placeholder}
        </Txt>
        <Icon n="down" size={20} color={C.arrow} />
      </Tap>
      <Sheet open={open} onClose={close} title={label}>
        {withSearch ? <Input search icon="search" label="Search" placeholder="Search" value={words} onChange={setWords} /> : null}
        <View>
          {shown.map((option, i) => (
            <Tap
              key={option.value}
              role="radio"
              on={option.value === value}
              onPress={() => {
                onChange(option.value);
                close();
              }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8, borderBottomWidth: i === shown.length - 1 ? 0 : 1, borderBottomColor: C.line }}
            >
              {option.icon ? <Icon n={option.icon} color={C.royal} /> : null}
              <View style={{ flex: 1 }}>
                <Txt v="b" raw={option.raw}>
                  {option.label}
                </Txt>
                {option.sub ? (
                  <Txt v="small" raw={option.raw}>
                    {option.sub}
                  </Txt>
                ) : null}
              </View>
              <Radio on={option.value === value} />
            </Tap>
          ))}
          {shown.length === 0 ? (
            <Txt v="sub" center style={{ paddingVertical: 24 }}>
              Nothing found
            </Txt>
          ) : null}
        </View>
      </Sheet>
    </>
  );
}

interface SliderProps {
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  /** What it sets, in English. */
  label: string;
  /** What a screen reader says for the value: "₹15,000". */
  say?: string;
  /** On a white card (not on blue). */
  light?: boolean;
  testID?: string;
}

/** A bar to slide (pay, distance). Put − and + beside it (`Stepper`) so nobody has to slide. */
export function Slider({ value, min, max, step, onChange, label, say, light = true, testID }: SliderProps) {
  const [wide, setWide] = useState(0);
  const from = useRef({ x: 0, pageX: 0 });
  const at = (x: number) => {
    if (wide <= 32) return;
    const share = Math.max(0, Math.min(1, (x - 16) / (wide - 32)));
    const next = Math.max(min, Math.min(max, min + Math.round((share * (max - min)) / step) * step));
    if (next !== value) onChange(next);
  };
  const part = max > min ? (Math.max(min, Math.min(max, value)) - min) / (max - min) : 0;
  return (
    <View
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      // The page behind must not take the finger away in the middle of a slide.
      onResponderTerminationRequest={() => false}
      onResponderGrant={(e) => {
        from.current = { x: e.nativeEvent.locationX, pageX: e.nativeEvent.pageX };
        at(e.nativeEvent.locationX);
      }}
      onResponderMove={(e) => at(from.current.x + e.nativeEvent.pageX - from.current.pageX)}
      onLayout={(e) => setWide(e.nativeEvent.layout.width)}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={t(label)}
      accessibilityValue={{ min, max, now: value, text: say }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => onChange(Math.max(min, Math.min(max, value + (e.nativeEvent.actionName === 'increment' ? step : -step))))}
      testID={testID}
      style={{ height: 44, justifyContent: 'center' }}
    >
      <View pointerEvents="none" style={{ height: 6, borderRadius: 3, backgroundColor: light ? '#BDD0F2' : 'rgba(255,255,255,.28)' }} />
      <View pointerEvents="none" style={{ position: 'absolute', left: Math.max(0, part * (wide - 32)), width: 32, height: 32, borderRadius: 16, borderWidth: 8, borderColor: light ? C.royal : '#7FB0FF', backgroundColor: C.white, boxShadow: '0px 6px 16px rgba(0,0,0,.35)' }} />
    </View>
  );
}

/** − number +: `<Stepper value={years} min={0} max={10} onChange={setYears} label="Experience" show="2 years" />`. */
export function Stepper({ value, min, max, step = 1, onChange, label, show, style, testID }: { value: number; min: number; max: number; step?: number; onChange: (value: number) => void; label: string; show?: string; style?: StyleProp<ViewStyle>; testID?: string }) {
  const part = (n: 'minus' | 'plus', by: number) => {
    const next = Math.max(min, Math.min(max, value + by));
    return (
      <Tap onPress={() => onChange(next)} disabled={next === value} label={n === 'minus' ? 'Less' : 'More'} hitSlop={6} testID={testID ? `${testID}-${n}` : undefined} style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: C.sky, alignItems: 'center', justifyContent: 'center', opacity: next === value ? 0.45 : 1 }}>
        <Icon n={n} size={22} sw={2.6} color={C.deep} />
      </Tap>
    );
  };
  return (
    <View accessibilityLabel={t(label)} style={[box('.count'), { padding: 5 }, style]}>
      {part('minus', -step)}
      <Txt center lines={1} style={{ flex: 1, fontSize: show && show.length > 6 ? 16 : 21, fontWeight: '800', lineHeight: 1.3 }}>
        {show ?? String(value)}
      </Txt>
      {part('plus', step)}
    </View>
  );
}

const tidy = (text: string) => {
  const d = text.replace(/\D/g, '').slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join(' / ');
};
/** "14 / 08 / 2002" → "2002-08-14"; null while it is not a real day. */
export function dateOf(text: string): string | null {
  const m = /^(\d{2}) \/ (\d{2}) \/ (\d{4})$/.exec(text);
  if (!m) return null;
  const key = `${m[3]}-${m[2]}-${m[1]}`;
  const day = new Date(`${key}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === key ? key : null;
}
/** "2002-08-14" → "14 / 08 / 2002" */
export const dateText = (key: string | null | undefined): string => (key ? key.split('-').reverse().join(' / ') : '');

/** A day typed with numbers: DD / MM / YYYY. `onChange` gets what is typed; `dateOf(text)` gives the day for the server. */
export function DateField({ value, onChange, label, error, testID }: { value: string; onChange: (text: string) => void; label: string; error?: boolean; testID?: string }) {
  return (
    <Input
      icon="cal"
      value={value}
      label={label}
      placeholder="DD / MM / YYYY"
      keyboard="number-pad"
      max={14}
      error={error}
      testID={testID}
      onChange={(text) => {
        // Deleting the line between two numbers takes the number before it too.
        const next = tidy(text);
        onChange(next === value && text.length < value.length ? tidy(next.replace(/\D/g, '').slice(0, -1)) : next);
      }}
    />
  );
}

/** A question in a sheet with two answers: "Delete this?" */
export function Ask({ open, title, sub, yes, no = 'Close', red = false, busy, onYes, onNo }: { open: boolean; title: string; sub?: string; yes: string; no?: string; red?: boolean; busy?: boolean; onYes: () => void; onNo: () => void }) {
  return (
    <Sheet
      open={open}
      onClose={onNo}
      title={title}
      foot={
        <>
          <Btn label={yes} kind={red ? 'red' : 'primary'} busy={busy} onPress={onYes} testID="ask-yes" />
          <Btn label={no} kind="ghost" onPress={onNo} disabled={busy} testID="ask-no" />
        </>
      }
    >
      {sub ? <Txt v="sub">{sub}</Txt> : null}
    </Sheet>
  );
}

/** Several chips that wrap. */
export const Chips = ({ children, gap = 8 }: { children: ReactNode; gap?: number }) => (
  <Row wrap gap={gap}>
    {children}
  </Row>
);

/** Choose one of some chips of the same width. */
export function PickOne<T extends string>({ options, value, onChange, cols = 3 }: { options: readonly Option<T>[]; value: T | null; onChange: (value: T) => void; cols?: number }) {
  return (
    <Grid cols={cols} gap={8}>
      {options.map((option) => (
        <Chip key={option.value} square raw={option.raw} icon={option.icon} on={option.value === value} onPress={() => onChange(option.value)}>
          {option.label}
        </Chip>
      ))}
    </Grid>
  );
}
