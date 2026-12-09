/**
 * Sezioni del sito pubblico, nell'ordine in cui compaiono in homepage.
 *
 * I numeri dei kicker (01, 02, ...) vengono dalla posizione in questo elenco:
 * le voci senza kicker non consumano un numero. Sia la homepage sia le pagine
 * interne leggono da qui, così un riordino non lascia numeri vecchi in giro.
 */

export type PublicSectionId =
  | "mappa"
  | "diario"
  | "associazione"
  | "comunita"
  | "partecipa"
  | "laboratori"
  | "passaporto";

export type SectionKicker = {
  title: string;
  subtitle: string;
  className?: string;
};

export type PublicSection = {
  id: PublicSectionId;
  /** Kicker mostrato in homepage; senza kicker la sezione non è numerata. */
  kicker?: SectionKicker;
  /** Nome della sezione usato dalle pagine interne quando non c'è un numero. */
  label?: string;
};

export const publicSections: PublicSection[] = [
  {
    id: "mappa",
    kicker: {
      title: "Mappa",
      subtitle: "Dove ci puoi trovare",
      className: "visit-kicker",
    },
  },
  {
    id: "diario",
    kicker: {
      title: "Diario della Factory",
      subtitle: "Storie, incontri, prossimi passi.",
    },
  },
  {
    id: "partecipa",
    kicker: {
      title: "Fanne parte",
      subtitle: "Il prossimo passo è il tuo.",
    },
  },
  {
    id: "associazione",
    kicker: {
      title: "L’associazione",
      subtitle: "Dal territorio, per il territorio.",
    },
  },
  {
    id: "laboratori",
    kicker: {
      title: "Cosa facciamo",
      subtitle: "Imparare facendo. Farlo insieme.",
    },
  },
  { id: "comunita", label: "Comunità" },
  {
    id: "passaporto",
    kicker: {
      title: "Passaporto digitale",
      subtitle: "Un QR per tutti gli eventi.",
    },
  },
];

/**
 * Numero del kicker (es. "02") della sezione, ricavato dalla sua posizione tra
 * le sezioni numerate; `null` se la sezione non ha kicker.
 */
export function sectionNumber(id: PublicSectionId): string | null {
  const numbered = publicSections.filter((section) => section.kicker);
  const position = numbered.findIndex((section) => section.id === id);
  return position === -1 ? null : String(position + 1).padStart(2, "0");
}

/**
 * Prefisso del kicker delle pagine interne: il numero della sezione a cui la
 * pagina appartiene, oppure il nome della sezione se non è numerata.
 */
export function sectionMarker(id: PublicSectionId): string {
  const number = sectionNumber(id);
  if (number) return number;
  const label = publicSections.find((section) => section.id === id)?.label;
  if (!label) throw new Error(`La sezione "${id}" non ha numero né etichetta.`);
  return label.toUpperCase();
}
