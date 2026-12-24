import { ELEMENTS, type Element } from './cards';

export type DeckChoice = Element | 'random';

export const ELEMENT_NAMES: Record<Element, string> = { air: 'Air', earth: 'Earth', fire: 'Fire', water: 'Water' };

const pickFrom = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]!;

/** Settles random decks. With three or more players it avoids repeats where it can. */
export function dealDecks(chosen: DeckChoice[]): Element[] {
  const taken = new Set<string>(chosen);
  return chosen.map((deck) => {
    if (deck !== 'random') return deck;
    const unused = chosen.length > 2 ? ELEMENTS.filter((e) => !taken.has(e)) : [];
    const element = pickFrom(unused.length ? unused : ELEMENTS);
    taken.add(element);
    return element;
  });
}

/** Short enough to fit three across a phone. */
const BOT_NAMES = [
  'Aldric', 'Aurenna', 'Brannoc', 'Brisela', 'Caelith', 'Corvane', 'Dagmyr', 'Delwyn', 'Eldrin', 'Elowyn',
  'Faelar', 'Fenwick', 'Garrick', 'Grizelda', 'Hadrik', 'Halvara', 'Ilyria', 'Isolde', 'Jorvik', 'Kaelen',
  'Kestrel', 'Linnea', 'Lorcan', 'Maelis', 'Mordane', 'Morwen', 'Nerys', 'Nyx', 'Oberyx', 'Orla',
  'Perrin', 'Quillon', 'Ravenna', 'Rowan', 'Sable', 'Seraphine', 'Taliesin', 'Thessaly', 'Ulric', 'Vaelin',
  'Vesper', 'Wrenna', 'Xanthe', 'Yorick', 'Ysolde', 'Zephyra', 'Zoltan',
];

/** A different random name for each bot, and none that a person at the table is using. */
export function botNames(count: number, taken: string[] = []): string[] {
  const used = new Set(taken.map((n) => n.toLowerCase()));
  const free = BOT_NAMES.filter((n) => !used.has(n.toLowerCase()));
  return Array.from({ length: count }, () => free.splice(Math.floor(Math.random() * free.length), 1)[0]!);
}
