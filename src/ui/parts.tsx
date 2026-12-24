import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { artUrl, cardBackUrl } from '../art';
import { cardDef, type Element } from '../game/cards';
import { MAX_START_HP, MIN_START_HP, startHp } from '../game/engine';
import type { Tag } from './tags';

export { ELEMENT_NAMES } from '../game/deal';

/** The finished card, trimmed to its frame. */
export function CardFace({ id }: { id: string }) {
  const def = cardDef(id);
  return (
    <div className="face">
      <img src={artUrl(id)} alt={`${def.name}, level ${def.level}. ${def.text.join('. ')}`} />
      {def.playtest && (
        <div className={`playtest ${def.ticks === undefined ? '' : 'above-icon'}`} aria-hidden="true">
          {def.text.map((line) => <span key={line}>{line}</span>)}
        </div>
      )}
    </div>
  );
}

/** The back every card shares, for cards that are face down or hidden. */
export const CardBack = ({ className = '' }: { className?: string }) => (
  <span className={`back ${className}`} style={{ '--art': `url("${cardBackUrl}")` } as CSSProperties} aria-hidden="true" />
);

export const Tags = ({ tags }: { tags: Tag[] }) => (
  <span className="tags">{tags.map((t) => <b key={t.text} className={`tag ${t.kind}`}>{t.text}</b>)}</span>
);

/** Only the painting from a card. */
export function Painting({ id, children, className = '' }: { id: string; children?: ReactNode; className?: string }) {
  return (
    <span className={`painting ${className}`} style={{ '--art': `url("${artUrl(id)}")` } as CSSProperties}>
      {children}
    </span>
  );
}

export function Pips({ level, element }: { level: number; element: Element }) {
  return (
    <span className="pips" data-element={element} aria-label={`Level ${level}`}>
      {Array.from({ length: level }, (_, i) => <i key={i} />)}
      {level === 0 && 'Free'}
    </span>
  );
}

const PILE_ICONS = {
  hand: (
    <>
      <path d="M7.6 12V5.6M11 12V3.4M14.4 12V4.4M17.8 13V7.4M7.8 17.6L3.6 12.6" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M6.35 11h12.7v4.4c0 4-2.5 6.9-6.2 6.9-2.9 0-4.6-1.2-5.9-3.3l-.6-1.2z" />
    </>
  ),
  deck: (
    <>
      <path d="M3.5 8.5h10.5a1.5 1.5 0 0 1 1.5 1.5v11a1.5 1.5 0 0 1-1.5 1.5h-10.5a1.5 1.5 0 0 1-1.5-1.5v-11a1.5 1.5 0 0 1 1.5-1.5z" />
      <path d="M6 5.4h11.1a1.5 1.5 0 0 1 1.5 1.5v12M9.2 2.2h11.1a1.5 1.5 0 0 1 1.5 1.5v12" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </>
  ),
  discard: (
    <>
      <path d="M3.5 5.6h17M9 5.2V3.2h6v2" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <path fillRule="evenodd" d="M5 8.2h14l-1 12.5a1.8 1.8 0 0 1-1.8 1.6H7.8A1.8 1.8 0 0 1 6 20.7zM8.7 11l.5 8.5h1.5l-.4-8.5zM13.7 11l-.4 8.5h1.5l.5-8.5z" />
    </>
  ),
};

/** What stands for a player's hand, deck and discard beside each count. */
export const PileIcon = ({ pile }: { pile: keyof typeof PILE_ICONS }) => (
  <svg className="pile-icon" viewBox="0 0 24 24" aria-hidden="true">{PILE_ICONS[pile]}</svg>
);

/** The kinds of match to choose from. */
export const TABLES = [
  { label: '2', players: 2, teams: false },
  { label: '3', players: 3, teams: false },
  { label: '4', players: 4, teams: false },
  { label: '2v2', players: 4, teams: true },
];

/** Starting Hit Points. Any number can be typed; leaving the box brings it within the limits. */
export function HpInput({ value, onChange }: { value: number; onChange: (hp: number) => void }) {
  /** What is being typed, or null when nobody is typing. */
  const [draft, setDraft] = useState<string | null>(null);
  function finish() {
    if (draft) onChange(startHp(Number(draft)));
    setDraft(null);
  }
  return (
    <label className="hp-input">
      <span>HP</span>
      <input
        inputMode="numeric"
        maxLength={3}
        aria-label={`Starting Hit Points, ${MIN_START_HP} to ${MAX_START_HP}`}
        value={draft ?? value}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setDraft(e.target.value.replace(/\D/g, ''))}
        onBlur={finish}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
    </label>
  );
}

export const CloseIcon = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4l12 12M16 4L4 16" /></svg>
);

export function Sheet({ title, onClose, children }: { title?: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        if (e.target !== ref.current) return; // a sheet opened on top of this one
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      <div className="sheet">
        <header>
          <h2>{title}</h2>
          <button className="close" aria-label="Close" onClick={onClose}>
            <CloseIcon />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

/** Cards side by side. Tapping one opens it full size, with the others either side. */
export function CardGallery({ cards }: { cards: { key: string | number; id: string; note?: string }[] }) {
  /** The card being looked at, by key: a discard can change while it is open. */
  const [zoom, setZoom] = useState<string | number | null>(null);
  const at = cards.findIndex((c) => c.key === zoom);
  return (
    <>
      <ul className="card-list">
        {cards.map((c) => (
          <li key={c.key}>
            <button className="choice" onClick={() => setZoom(c.key)}><CardFace id={c.id} /></button>
            {c.note && <span>{c.note}</span>}
          </li>
        ))}
      </ul>
      {at >= 0 && (
        <Sheet title={cardDef(cards[at]!.id).name} onClose={() => setZoom(null)}>
          <div className="zoom"><CardFace id={cards[at]!.id} /></div>
          <div className="pair">
            <button disabled={at === 0} onClick={() => setZoom(cards[at - 1]!.key)}>Previous</button>
            <button disabled={at === cards.length - 1} onClick={() => setZoom(cards[at + 1]!.key)}>Next</button>
          </div>
        </Sheet>
      )}
    </>
  );
}
