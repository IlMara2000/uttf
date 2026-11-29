"use client";

import {
  clearConsent,
  useCookiePreferences,
  writeConsent,
  type ConsentCategory,
} from "@/lib/cookie-consent";

const categories: { id: ConsentCategory; title: string; detail: string }[] = [
  {
    id: "maps",
    title: "Mappa Google",
    detail:
      "Mostra la mappa della sede nella home. Se la consenti, Google Ireland Ltd può ricevere il tuo indirizzo IP e impostare i propri cookie.",
  },
  {
    id: "video",
    title: "Video YouTube",
    detail:
      "Riproduce i video della pagina Video e live. Se li consenti, Google Ireland Ltd può ricevere il tuo indirizzo IP e impostare i propri cookie.",
  },
];

export default function CookiePreferences() {
  const preferences = useCookiePreferences();

  return (
    <section id="preferenze" className="legal-section consent-panel">
      <span className="eyebrow">Preferenze</span>
      <h2>Contenuti di terze parti</h2>
      <p>
        Mappa e video restano spenti finché non li carichi: la tua scelta viene
        ricordata solo su questo dispositivo e puoi cambiarla quando vuoi. I cookie
        tecnici necessari al funzionamento del sito non sono disattivabili.
      </p>
      <div className="consent-list">
        {categories.map((category) => {
          const current = preferences[category.id];
          return (
            <div className="consent-row" key={category.id}>
              <div>
                <h3>{category.title}</h3>
                <p>{category.detail}</p>
              </div>
              <div
                className="consent-choice"
                role="group"
                aria-label={`Consenso per ${category.title}`}
              >
                <button
                  type="button"
                  aria-pressed={current === "granted"}
                  onClick={() => writeConsent(category.id, "granted")}
                >
                  Consenti
                </button>
                <button
                  type="button"
                  aria-pressed={current === "denied"}
                  onClick={() => writeConsent(category.id, "denied")}
                >
                  Nega
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <div className="consent-panel-foot">
        <button type="button" className="text-link" onClick={clearConsent}>
          Ripristina le scelte iniziali
        </button>
        <span aria-live="polite">
          {preferences.maps || preferences.video
            ? "Preferenze salvate su questo dispositivo."
            : "Nessuna preferenza salvata: ti chiederemo conferma al momento del caricamento."}
        </span>
      </div>
    </section>
  );
}
