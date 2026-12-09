import "server-only";

import { emailConfigured, sendEmail } from "@/lib/email/server";

/** Email del passaporto: codice di accesso e benvenuto. */
export { emailConfigured };

export async function sendPassportCode(input: {
  to: string;
  firstName: string;
  username: string;
  code: string;
  minutes: number;
}): Promise<{ sent: boolean; error?: string }> {
  return sendEmail({
    to: input.to,
    subject: "Il tuo codice di accesso — Passaporto UTTF",
    text: [
      `Ciao ${input.firstName},`,
      "",
      `ecco il codice per entrare nel tuo Passaporto Digitale: ${input.code}`,
      `Username: ${input.username}`,
      "",
      `Il codice vale ${input.minutes} minuti e si usa una volta sola.`,
      "Se non hai richiesto tu l’accesso, ignora questa email: il passaporto resta al sicuro.",
      "",
      "Under The Tower Factory",
    ].join("\n"),
  });
}

export async function sendPassportWelcome(input: {
  to: string;
  firstName: string;
  username: string;
}): Promise<{ sent: boolean; error?: string }> {
  return sendEmail({
    to: input.to,
    subject: "Il tuo Passaporto Digitale è pronto — UTTF",
    text: [
      `Ciao ${input.firstName},`,
      "",
      "il tuo Passaporto Digitale Under The Tower è attivo.",
      `Username: ${input.username}`,
      "",
      "Il QR personale è permanente: mostralo alle imprese che partecipano agli eventi per raccogliere i timbri.",
      "Per entrare ti serve solo lo username e un codice che inviamo a questa email: nessuna password da ricordare.",
      "",
      "Under The Tower Factory",
    ].join("\n"),
  });
}
