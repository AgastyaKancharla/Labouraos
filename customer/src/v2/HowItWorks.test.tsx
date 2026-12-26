import { fireEvent, render, screen } from '@testing-library/react-native';
import { FILM_SCENES, FILM_WORDS, SCENE_MS, filmLang, type FilmLang } from './data/howItWorks';
import { HowItWorks } from './HowItWorks';

const LANGS: readonly FilmLang[] = ['en', 'hi', 'kn'];

describe('the film "How Laboura works": its words', () => {
  it('is six scenes of five seconds: 30 seconds', () => {
    expect(FILM_SCENES).toHaveLength(6);
    expect(FILM_SCENES.length * SCENE_MS).toBe(30000);
  });

  it('has a title and a line for every scene in English, Hindi and Kannada', () => {
    for (const scene of FILM_SCENES) {
      for (const lang of LANGS) {
        expect(scene.title[lang].trim().length).toBeGreaterThan(0);
        expect(scene.line[lang].trim().length).toBeGreaterThan(0);
      }
    }
    for (const lang of LANGS) {
      for (const word of Object.values<string>(FILM_WORDS[lang])) expect(word.trim().length).toBeGreaterThan(0);
    }
  });

  it("says today's fees and promise the same way in every language", () => {
    const pay = FILM_SCENES.find((s) => s.art === 'pay');
    const promise = FILM_SCENES.find((s) => s.art === 'promise');
    for (const lang of LANGS) {
      expect(pay?.line[lang]).toContain('₹499');
      expect(pay?.line[lang]).toContain('₹499 + GST');
      expect(pay?.line[lang]).toContain('15%');
      expect(promise?.line[lang]).toContain('3');
    }
  });

  it('never promises a job within a number of days, a phone number or police verification', () => {
    for (const scene of FILM_SCENES) {
      expect(scene.line.en).not.toMatch(/30 days|within|guarantee|police|phone number/i);
    }
  });

  it('picks its language from the language chosen on the first screen', () => {
    expect(filmLang('English')).toBe('en');
    expect(filmLang('हिन्दी')).toBe('hi');
    expect(filmLang('ಕನ್ನಡ')).toBe('kn');
    expect(filmLang('తెలుగు')).toBe('te');
    expect(filmLang('தமிழ்')).toBe('ta');
    expect(filmLang('മലയാളം')).toBe('ml');
    expect(filmLang('ਪੰਜਾਬੀ')).toBe('en');
  });
});

describe('the film "How Laboura works": playing it', () => {
  it('shows nothing until it is opened', async () => {
    await render(<HowItWorks visible={false} lang="en" onClose={() => undefined} />);
    expect(screen.queryByTestId('film')).toBeNull();
  });

  it('starts on the first scene', async () => {
    await render(<HowItWorks visible lang="en" onClose={() => undefined} />);
    expect(screen.getByText('How Laboura works')).toBeTruthy();
    expect(screen.getByText('What Laboura does')).toBeTruthy();
    expect(screen.getByText('Laboura connects people who want work with businesses that need staff.')).toBeTruthy();
  });

  it('Next goes through every scene to the end, where it can be played again', async () => {
    await render(<HowItWorks visible lang="en" onClose={() => undefined} />);
    for (const scene of FILM_SCENES.slice(1)) {
      await fireEvent.press(screen.getByTestId('film-next'));
      expect(screen.getByText(scene.title.en)).toBeTruthy();
    }
    expect(screen.getByText('Not sure about a payment? Call Laboura first.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('film-next'));
    expect(screen.getByText('Play again')).toBeTruthy();
    expect(screen.queryByTestId('film-next')).toBeNull();
    await fireEvent.press(screen.getByTestId('film-again'));
    expect(screen.getByText('What Laboura does')).toBeTruthy();
    expect(screen.getByTestId('film-next')).toBeTruthy();
  });

  it('Back goes one scene back and stops at the first', async () => {
    await render(<HowItWorks visible lang="en" onClose={() => undefined} />);
    await fireEvent.press(screen.getByTestId('film-next'));
    expect(screen.getByText('Free to join')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('film-back'));
    expect(screen.getByText('What Laboura does')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('film-back'));
    expect(screen.getByText('What Laboura does')).toBeTruthy();
  });

  it('can be paused and played again', async () => {
    await render(<HowItWorks visible lang="en" onClose={() => undefined} />);
    expect(screen.getByTestId('film-pause').props.accessibilityLabel).toBe('Pause');
    await fireEvent.press(screen.getByTestId('film-pause'));
    expect(screen.getByTestId('film-pause').props.accessibilityLabel).toBe('Play');
    await fireEvent.press(screen.getByTestId('film-stage'));
    expect(screen.getByTestId('film-pause').props.accessibilityLabel).toBe('Pause');
  });

  it('plays in Hindi and in Kannada', async () => {
    const hindi = await render(<HowItWorks visible lang="hi" onClose={() => undefined} />);
    expect(screen.getByText('Laboura क्या करता है')).toBeTruthy();
    expect(screen.getByTestId('film-close').props.accessibilityLabel).toBe('बंद करें');
    await hindi.unmount();
    await render(<HowItWorks visible lang="kn" onClose={() => undefined} />);
    expect(screen.getByText('Laboura ಏನು ಮಾಡುತ್ತದೆ')).toBeTruthy();
    expect(screen.getByTestId('film-close').props.accessibilityLabel).toBe('ಮುಚ್ಚಿ');
  });

  it('Close tells the screen to shut it', async () => {
    const onClose = jest.fn();
    await render(<HowItWorks visible lang="en" onClose={onClose} />);
    await fireEvent.press(screen.getByTestId('film-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
