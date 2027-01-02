import type { TextStyle, ViewStyle } from 'react-native';
import { CSS, type CssName } from './css.gen';

export type { CssName } from './css.gen';

/**
 * Every rule of the design by its own name (made by scripts/blue-css.py), so a screen can be drawn from the design's HTML
 * class by class: `<article class="job10"><b>..</b>` is `<View style={box('.job10')}><Txt style={all('.job10 b')}>`.
 * - `box`: size, space, colour behind, border, shadow → for a View.
 * - `txt`: colour and letters → for the Txt inside it (text does not inherit in React Native).
 * - `all`: both → for a Txt that is the element itself.
 * Several names: the later one wins, as in the design: `box('.card', '.card.deep')`.
 * Not in here: small-phone sizes, ::before drawings, animations, pictures behind (look in laboura.css).
 */
export const box = (...names: CssName[]): ViewStyle => Object.assign({}, ...names.map((n) => CSS[n][0])) as ViewStyle;
export const txt = (...names: CssName[]): TextStyle => Object.assign({}, ...names.map((n) => CSS[n][1])) as TextStyle;
export const all = (...names: CssName[]): TextStyle => Object.assign({}, ...names.map((n) => ({ ...CSS[n][0], ...CSS[n][1] }))) as TextStyle;
