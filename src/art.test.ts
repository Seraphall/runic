import { expect, test } from 'vitest';
import { toCardArt } from './art';

test('ids come from the path inside art/cards, in natural order', () => {
  const art = toCardArt({
    '/art/cards/rune-10.png': '/a.png',
    '/art/cards/rune-2.webp': '/b.webp',
    '/art/cards/fire/ember.jpg': '/c.jpg',
  });
  expect(art).toEqual([
    { id: 'fire/ember', url: '/c.jpg' },
    { id: 'rune-2', url: '/b.webp' },
    { id: 'rune-10', url: '/a.png' },
  ]);
});
