import { LEGAL_ENTITY } from '@/lib/legal-entity';

/** Testo delle email. Builder puri: nessun invio, nessun accesso alla rete.
 * Così il contenuto si legge e si testa senza un provider configurato. */

export type EmailMessage = { to: string; subject: string; text: string };

/** Riferimento breve da citare al telefono: le prime 8 cifre del UUID. */
export function shortReference(reference: string): string {
  return reference.replace(/-/g, '').slice(0, 8).toUpperCase();
}

function italianDate(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return iso;
  return date.toLocaleString('it-IT', { timeZone: 'Europe/Rome' });
}

export type ReceiptInput = {
  to: string;
  firstName: string;
  reference: string;
  labTitle: string;
  schedule: string;
  location: string;
  fee: string;
  minor: boolean;
  documentAttached: boolean;
  accepted: boolean;
};

/** Ricevuta al richiedente: dice che la richiesta è arrivata e che il posto
 * non è ancora confermato. Non promette nulla che lo staff non abbia deciso. */
export function receiptEmail(input: ReceiptInput): EmailMessage {
  const lines = [
    `Ciao ${input.firstName},`,
    '',
    `abbiamo ricevuto la tua richiesta di partecipazione a “${input.labTitle}”.`,
    '',
    `Riferimento: ${input.reference}`,
  ];
  if (input.schedule) lines.push(`Quando: ${input.schedule}`);
  if (input.location) lines.push(`Dove: ${input.location}`);
  if (input.fee) lines.push(`Quota: ${input.fee}`);

  lines.push('');
  if (input.documentAttached) {
    lines.push('La richiesta è accompagnata dall’autorizzazione firmata.');
  } else if (input.accepted) {
    lines.push(
      'La richiesta è stata inviata con l’accettazione delle condizioni del modulo.',
    );
  } else if (input.minor) {
    lines.push(
      'La richiesta è stata inviata dal tutore, come previsto per chi è minorenne.',
    );
  }

  lines.push(
    '',
    'Il posto non è ancora confermato: lo staff controlla la richiesta e ti risponde a questo indirizzo.',
    `Se qualcosa non torna, rispondi a questa email o scrivi a ${LEGAL_ENTITY.email}.`,
    '',
    LEGAL_ENTITY.name,
  );

  return {
    to: input.to,
    subject: `Richiesta ricevuta — ${input.labTitle} — rif. ${shortReference(input.reference)}`,
    text: lines.join('\n'),
  };
}

export type StaffAlertInput = {
  to: string;
  participant: string;
  email: string;
  phone: string;
  reference: string;
  labTitle: string;
  createdAt: string;
  minor: boolean;
  documentAttached: boolean;
  accepted: boolean;
  archiveLink: string;
};

/** Avviso allo staff: i dati che servono per decidere, senza aprire subito
 * l'archivio. Il collegamento porta al dettaglio della richiesta. */
export function staffAlertEmail(input: StaffAlertInput): EmailMessage {
  const documents = input.documentAttached
    ? 'autorizzazione firmata allegata'
    : input.minor
      ? 'autorizzazione non allegata'
      : 'non prevista per questa attività';

  const text = [
    'Nuova richiesta di iscrizione',
    '',
    `Attività: ${input.labTitle}`,
    `Partecipante: ${input.participant} (${input.minor ? 'minorenne' : 'adulto'})`,
    `Email: ${input.email}`,
    `Telefono: ${input.phone}`,
    `Riferimento: ${shortReference(input.reference)} (${input.reference})`,
    `Inviata: ${italianDate(input.createdAt)}`,
    `Documenti: ${documents}`,
    `Accettazione invio online: ${input.accepted ? 'sì' : 'no'}`,
    '',
    `Apri l’archivio: ${input.archiveLink}`,
  ].join('\n');

  return {
    to: input.to,
    subject: `Nuova richiesta — ${input.labTitle} — ${input.participant}`,
    text,
  };
}
