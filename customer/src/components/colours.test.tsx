import { StyleSheet } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { I18nProvider } from '@/i18n';
import { createMemoryStore } from '@/lib/storage';
import { accents, colors } from '@/theme';
import { Card } from './Card';
import { HeroCard } from './HeroCard';
import { IconTile } from './IconTile';
import { StatGrid, StatTile } from './StatTile';
import { StatusChip } from './StatusChip';
import { StepList } from './StepList';
import { Text } from './Text';

const flat = (node: { props: { style?: unknown } }) => StyleSheet.flatten(node.props.style as never) as Record<string, unknown>;

async function renderI18n(ui: React.ReactElement) {
  return render(
    <I18nProvider storage={createMemoryStore()} initialLanguage="en">
      {ui}
    </I18nProvider>,
  );
}

// Since 27 Dec 2026 the app has its own look: flat, straight, no coloured bars, no emoji and no shape behind a drawing.
describe('HeroCard', () => {
  it('a flat navy plate with a white title, the role line and its content; no emoji', async () => {
    await render(
      <HeroCard eyebrow="Job seeker · JS-1234" title="Ravi" emoji="🔍" testID="hero">
        <Text>Day 12 of 30</Text>
      </HeroCard>,
    );
    expect(screen.getByTestId('hero')).toHaveTextContent(/Job seeker · JS-1234.*Ravi.*Day 12 of 30/);
    expect(flat(screen.getByText('Ravi')).color).toBe(colors.white);
    expect(flat(screen.getByTestId('hero')).backgroundColor).toBe(colors.navy);
    expect(screen.queryByText('🔍')).toBeNull();
  });
});

describe('StatTile', () => {
  it('a navy frame and no coloured bar; royal keeps the number in ink', async () => {
    await render(
      <StatGrid>
        <StatTile label="Vacancies" value={3} accent="royal" icon="briefcase" testID="tile" />
      </StatGrid>,
    );
    expect(screen.queryByTestId('tile-bar-royal')).toBeNull();
    expect(flat(screen.getByTestId('tile')).borderColor).toBe(colors.navy);
    expect(flat(screen.getByText('3')).color).toBe(colors.ink);
    expect(screen.getByTestId('tile').props.accessibilityLabel).toBe('Vacancies: 3');
  });

  it.each([
    ['good', colors.greenText],
    ['gold', colors.navy],
    ['orange', colors.crit],
    ['red', colors.tomato],
  ] as const)('warning tone %s colours the number in the colour of its family that can be read', async (accent, fg) => {
    await render(<StatTile label="Due" value="₹200" accent={accent} testID="tile" />);
    expect(flat(screen.getByText('₹200')).color).toBe(fg);
    expect(accents[accent].fg).toBe(fg);
  });
});

describe('IconTile, StatusChip and Card', () => {
  it('a drawing stands on the page: no coloured square behind it', async () => {
    await render(<IconTile icon="camera" accent="gold" testID="t" />);
    expect(flat(screen.getByTestId('t-gold', { includeHiddenElements: true })).backgroundColor).toBeUndefined();
  });

  it('a tag that needs the person: navy words on orange', async () => {
    await render(<StatusChip label="Checks pending" tone="amber" testID="chip" />);
    expect(flat(screen.getByText('Checks pending')).color).toBe(colors.navy);
    expect(flat(screen.getByTestId('chip')).backgroundColor).toBe(colors.orangeRaw);
  });

  it('a card has a navy line, its title, and no coloured bar or emoji', async () => {
    await render(
      <Card title="Call me back" accent="cyan" emoji="📞" testID="c">
        <Text>x</Text>
      </Card>,
    );
    expect(screen.queryByTestId('c-accent-cyan')).toBeNull();
    expect(flat(screen.getByTestId('c')).borderColor).toBe(colors.navy);
    expect(screen.getByText('Call me back')).toBeTruthy();
    expect(screen.queryByText('📞')).toBeNull();
  });
});

describe('StepList with colour-coded steps', () => {
  it('each step has its own tile colour, done steps a green tick, the next step highlighted', async () => {
    await renderI18n(
      <StepList
        testID="s"
        steps={[
          { key: 'phone', label: 'Mobile number checked', state: 'done', icon: 'phone', accent: 'royal' },
          { key: 'selfie', label: 'Selfie', state: 'in_progress', icon: 'camera', accent: 'gold' },
          { key: 'id', label: 'ID check', state: 'not_started', icon: 'id-card', accent: 'orange' },
        ]}
      />,
    );
    expect(screen.getByTestId('s-phone-tile-royal', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByTestId('s-selfie-tile-gold', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByTestId('s-id-tile-orange', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByTestId('s-phone-tick')).toBeTruthy();
    expect(flat(screen.getByTestId('s-selfie-in_progress')).backgroundColor).toBe(colors.amber100);
    expect(flat(screen.getByTestId('s-id-not_started')).backgroundColor).toBeUndefined();
    expect(screen.getByTestId('s-selfie-in_progress').props.accessibilityLabel).toBe('Selfie: In progress');
  });
});
