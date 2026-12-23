import { cardArt } from './art';

export function App() {
  return (
    <main>
      <h1>Runic</h1>
      {cardArt.length === 0 ? (
        <p>No card art yet. Images added to art/cards will show up here.</p>
      ) : (
        <ul className="cards">
          {cardArt.map(({ id, url }) => (
            <li key={id}>
              <img src={url} alt={id} loading="lazy" />
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
