export interface CardArt {
  /** Path inside art/cards without the extension, e.g. "fire/ember". */
  id: string;
  url: string;
}

export function toCardArt(files: Record<string, string>): CardArt[] {
  return Object.entries(files)
    .map(([path, url]) => ({
      id: path.replace(/^\/art\/cards\//, '').replace(/\.[^.]+$/, ''),
      url,
    }))
    .sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
}

/** Every image in art/cards, picked up at build time and shrunk to phone size. */
export const cardArt = toCardArt(
  import.meta.glob<string>('/art/cards/**/*.{png,jpg,jpeg,webp,avif,PNG,JPG,JPEG,WEBP}', {
    eager: true,
    query: { w: '640', format: 'webp', quality: '78' },
    import: 'default',
  }),
);

const urls = new Map(cardArt.map((a) => [a.id, a.url]));
export const artUrl = (id: string) => urls.get(id);

export const cardBackUrl = Object.values(
  import.meta.glob<string>('/art/card-back.jpg', { eager: true, query: { w: '640', format: 'webp', quality: '80' }, import: 'default' }),
)[0]!;
