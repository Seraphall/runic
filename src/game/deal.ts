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

/** Named by deck: "Fire bot", "Fire bot 2". */
export function botNames(elements: Element[]): string[] {
  return elements.map((e, i) => {
    const nth = elements.slice(0, i + 1).filter((x) => x === e).length;
    return `${ELEMENT_NAMES[e]} bot${nth > 1 ? ` ${nth}` : ''}`;
  });
}
