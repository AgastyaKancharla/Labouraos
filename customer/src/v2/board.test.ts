import { wordsWide } from '@/theme/letterWidths';
import { wordSize } from './board';

/** A trade is painted as big as it fits, and no word of it is ever broken (Telugu and Tamil words were, on 27 Dec 2026). */
describe('how big a word is painted on a board', () => {
  it('a short trade gets the full size; a long one gets smaller', () => {
    expect(wordSize('Cook', 284, 98)).toBe(98);
    expect(wordSize('Receptionist', 284, 98)).toBeLessThan(98);
  });

  it.each(['వంటవారు', 'சமையல்காரர்', 'അടുക്കള സഹായി', 'ಅಡುಗೆಯವರು', 'रसोई सहायक', 'Security guard', 'Air-conditioner technician'])('%s: its longest word fits whole on a small phone', (words) => {
    for (const room of [118, 200, 244]) {
      const px = wordSize(words, room, 76);
      const longest = Math.max(...words.split(' ').map((w) => wordsWide(w.toUpperCase(), 'board')));
      if (px > 16) expect(px * longest).toBeLessThanOrEqual(room);
    }
  });
});
