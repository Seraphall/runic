import { useState } from 'react';
import { CARDS, ELEMENTS, type Element } from '../game/cards';
import type { GameState } from '../game/engine';
import { install, isApple, useInstallState } from '../install';
import type { DeckChoice } from '../game/deal';
import { NAME_LENGTH } from '../net/room';
import { loadDecks, loadName, saveDecks, saveName, type Decks } from '../save';
import { applyUpdate, dismissUpdate, useUpdateReady } from '../update';
import { CardGallery, CloseIcon, ELEMENT_NAMES, HpInput, Painting, Sheet, TABLES } from './parts';

const EMBLEM: Record<Element, string> = {
  air: 'air/clash-of-wind-dragons',
  earth: 'earth/fury-of-earth',
  fire: 'fire/phoenix',
  water: 'water/maelstrom',
};

interface Props {
  saved: GameState | null;
  onStart: (decks: Decks) => void;
  onContinue: (s: GameState) => void;
  onOnline: () => void;
}

export function Menu({ saved, onStart, onContinue, onOnline }: Props) {
  const [decks, setDecks] = useState<Decks>(loadDecks);
  const [name, setName] = useState(loadName);
  const [sheet, setSheet] = useState<'cards' | 'rules' | 'install' | null>(null);

  const installState = useInstallState();

  function save() {
    saveDecks(decks);
    saveName(name.trim());
  }

  function begin() {
    save();
    onStart(decks);
  }

  const botDeck = (i: number, label: string) => (
    <select
      key={i}
      aria-label={label}
      value={decks.bots[i]}
      onChange={(e) => setDecks({ ...decks, bots: decks.bots.map((d, j) => (j === i ? (e.target.value as DeckChoice) : d)) })}
    >
      <option value="random">Random</option>
      {ELEMENTS.map((e) => <option key={e} value={e}>{ELEMENT_NAMES[e]}</option>)}
    </select>
  );

  return (
    <main className="menu">
      <UpdateNotice />
      <h1>Runic</h1>
      <div className="decks" role="radiogroup" aria-labelledby="your-deck">
        <b id="your-deck">Your deck</b>
        <label className="random">
          <input type="radio" name="mine" checked={decks.mine === 'random'} onChange={() => setDecks({ ...decks, mine: 'random' })} />
          <span>Random</span>
        </label>
        {ELEMENTS.map((e) => (
          <label key={e} data-element={e}>
            <input type="radio" name="mine" checked={decks.mine === e} onChange={() => setDecks({ ...decks, mine: e })} />
            <Painting id={EMBLEM[e]} />
            <b>{ELEMENT_NAMES[e]}</b>
          </label>
        ))}
      </div>
      <div className="table-setup">
        <label htmlFor="name">Name</label>
        <input id="name" value={name} maxLength={NAME_LENGTH} placeholder="You" autoComplete="nickname" onChange={(e) => setName(e.target.value)} />
        <span id="players">Players</span>
        <div className="size-hp">
          <div className="chips" role="radiogroup" aria-labelledby="players">
            {TABLES.map(({ label, players, teams }) => (
              <label key={label}>
                <input type="radio" name="players" checked={decks.players === players && decks.teams === teams} onChange={() => setDecks({ ...decks, players, teams })} />
                <span>{label}</span>
              </label>
            ))}
          </div>
          <HpInput value={decks.hp} onChange={(hp) => setDecks((d) => ({ ...d, hp }))} />
        </div>
        <span>{decks.players === 2 ? 'Bot' : 'Bots'}</span>
        <div className="bots">
          {decks.teams ? (
            <>
              <div><small>Partner</small>{botDeck(1, "Partner's deck")}</div>
              <div><small>Opponent</small>{botDeck(0, "First opponent's deck")}</div>
              <div><small>Opponent</small>{botDeck(2, "Second opponent's deck")}</div>
            </>
          ) : decks.bots.slice(0, decks.players - 1).map((_, i) => botDeck(i, `Bot ${i + 1}'s deck`))}
        </div>
      </div>
      <div className="menu-buttons">
        <div className="pair">
          <button className="primary" onClick={begin}>New match</button>
          <button onClick={() => { save(); onOnline(); }}>Play online</button>
        </div>
        {saved && (
          <button onClick={() => onContinue(saved)}>
            Continue {ELEMENT_NAMES[saved.players[0]!.element]}{' '}
            {saved.teams ? 'in 2v2' : 'against '}
            {saved.teams ? null : saved.players.length > 2 ? `${saved.players.length - 1} bots` : ELEMENT_NAMES[saved.players[1]!.element]}
          </button>
        )}
        <div className="pair">
          <button onClick={() => setSheet('cards')}>Cards</button>
          <button onClick={() => setSheet('rules')}>How to play</button>
        </div>
        {installState !== 'installed' && (
          <button className="download" onClick={() => (installState === 'ready' ? void install() : setSheet('install'))}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3v10M5.5 8.5L10 13l4.5-4.5M4 17h12" /></svg>
            Download app
          </button>
        )}
      </div>
      {sheet === 'cards' && <CardList start={decks.mine === 'random' ? 'air' : decks.mine} onClose={() => setSheet(null)} />}
      {sheet === 'install' && (
        <Sheet title="Download app" onClose={() => setSheet(null)}>
          <p>
            {isApple()
              ? 'In Safari, tap the Share button, then choose “Add to Home Screen”.'
              : 'Open your browser menu and choose “Install app” or “Add to Home screen”. If you don’t see it, open this page in Chrome or Edge.'}
          </p>
        </Sheet>
      )}
      {sheet === 'rules' && <Rules onClose={() => setSheet(null)} />}
    </main>
  );
}

/** Only on the menu, so it never interrupts a match. */
function UpdateNotice() {
  const ready = useUpdateReady();
  return (
    <div className="update" role="status">
      {ready && (
        <div>
          <span>A new version is ready</span>
          <button className="primary" onClick={applyUpdate}>Reload</button>
          <button className="close" aria-label="Dismiss" onClick={dismissUpdate}>
            <CloseIcon />
          </button>
        </div>
      )}
    </div>
  );
}

function CardList({ start, onClose }: { start: Element; onClose: () => void }) {
  const [element, setElement] = useState(start);
  const cards = [...CARDS.values()].filter((c) => c.element === element).sort((a, b) => a.level - b.level);
  return (
    <Sheet title="Cards" onClose={onClose}>
      <div className="chips" role="group" aria-label="Deck">
        {ELEMENTS.map((e) => (
          <button key={e} aria-pressed={e === element} onClick={() => setElement(e)}>{ELEMENT_NAMES[e]}</button>
        ))}
      </div>
      <CardGallery cards={cards.map((c) => ({ key: c.id, id: c.id, note: `${c.copies} in deck` }))} />
    </Sheet>
  );
}

export function Rules({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title="How to play" onClose={onClose}>
      <div className="prose">
        <p>Objective: Bring all opponents to 0 HP. Healing cannot exceed the starting HP. A player who can’t draw at the start of their turn loses by draw-out.</p>
        <p>With 3 or 4 players, turns go around the table. When a player falls, their Constants leave play, along with any Constants aimed only at them.</p>
        <p>In 2v2, partners sit across from each other, so the teams take turns. “All opponents” leaves your partner out, and any card with a target can be used on your partner. If your partner falls, you play on, and your team wins when both opponents are out.</p>
        <h3>Your turn</h3>
        <p>You draw a card, your Runes recharge, and your Constants tick, oldest first. Then you place one Rune, either in a free slot (up to 4) or on a Rune you have, raising it to level 3 at most.</p>
        <p>Cast as many spells as your Runes allow. Each spell uses up one whole Rune of its level or higher until your next turn. If you end your turn with more than 6 cards in hand, discard until you hold 6.</p>
        <p>Once per turn each, you can Rune Tap (use up a Rune to draw a card) and Cycle (discard a card to draw one).</p>
        <p>Everyone except the first player gets a free Rune Tap on their first two turns, which draws a card without using up a Rune.</p>
        <h3>On the cards</h3>
        <dl>
          <dt>Play, Tick</dt><dd>Play happens when you cast. Tick happens at the start of each of your turns.</dd>
          <dt>Constant</dt><dd>Stays in play. The number is how many ticks it lasts. With no number it stays until removed or used up.</dd>
          <dt>Stack</dt><dd>Cast it right after the named card, in the same turn, and it counts as one level lower.</dd>
          <dt>Block, Reflect</dt><dd>Block absorbs damage to you. Reflect also sends it back.</dd>
          <dt>Flip</dt><dd>A flipped Constant does nothing and misses its next tick. The tick is delayed, not lost.</dd>
          <dt>Several effects</dt><dd>When a card says to do one thing and another, do at least one. The rest are optional.</dd>
          <dt>Chance</dt><dd>A coin flip.</dd>
        </dl>
      </div>
    </Sheet>
  );
}
