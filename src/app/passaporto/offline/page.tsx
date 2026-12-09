import Link from "next/link";

export default function PassportOfflinePage() {
  return (
    <main className="pp-shell">
      <span className="pp-kicker">Passaporto UTTF</span>
      <h1 className="pp-title">
        Sei offline.
        <br />
        <em>Riprova</em>
        <br />
        tra poco.
      </h1>
      <p className="pp-lead">
        Il passaporto si apre con la connessione attiva. I timbri restano salvati sul server.
      </p>
      <Link href="/passaporto/card" className="pp-btn">Riapri il passaporto</Link>
    </main>
  );
}
