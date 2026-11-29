import 'server-only';

import { ageOn, type RegistrationAnswers } from '@/lib/registrations/model';
import {
  receiptEmail,
  staffAlertEmail,
  mirrorStallEmail,
  agentUnreachableEmail,
  type EmailMessage,
} from './messages';

/**
 * Invio delle email transazionali.
 *
 * Il provider si sceglie con le variabili d'ambiente: qualunque servizio che
 * accetti `POST` con `{ from, to, subject, text }` e una chiave Bearer va bene
 * (Resend è il formato predefinito). Senza chiave o mittente non si invia
 * nulla: la richiesta è già salvata e non deve fallire per un'email.
 */

const DEFAULT_API_URL = 'https://api.resend.com/emails';

export type SendResult = { sent: boolean; error?: string };

export function emailConfigured(): boolean {
  return Boolean(process.env.EMAIL_API_KEY && process.env.EMAIL_FROM);
}

export async function sendEmail(message: EmailMessage): Promise<SendResult> {
  if (!emailConfigured()) return { sent: false, error: 'EMAIL_NOT_CONFIGURED' };

  try {
    const response = await fetch(process.env.EMAIL_API_URL || DEFAULT_API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.EMAIL_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM,
        to: [message.to],
        subject: message.subject,
        text: message.text,
      }),
      // Il richiedente sta aspettando la risposta: meglio perdere l'email che
      // tenere la richiesta appesa al provider.
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return { sent: false, error: `HTTP ${response.status}` };
    return { sent: true };
  } catch (error) {
    return {
      sent: false,
      error: error instanceof Error ? error.message : 'errore sconosciuto',
    };
  }
}

export type RegistrationEmailInput = {
  origin: string;
  reference: string;
  labTitle: string;
  schedule: string;
  location: string;
  fee: string;
  slug: string;
  answers: RegistrationAnswers;
  documentAttached: boolean;
};

/** Ricevuta al richiedente e avviso allo staff, in parallelo.
 * Non lancia mai: un'email persa non annulla un'iscrizione riuscita. */
export async function sendRegistrationEmails(
  input: RegistrationEmailInput,
): Promise<void> {
  const { answers } = input;
  const age = ageOn(answers.birthDate);
  const minor = age >= 0 && age < 18;
  const staff = process.env.STAFF_EMAIL;

  const jobs: Promise<SendResult>[] = [
    sendEmail(
      receiptEmail({
        to: answers.email,
        firstName: answers.firstName,
        reference: input.reference,
        labTitle: input.labTitle,
        schedule: input.schedule,
        location: input.location,
        fee: input.fee,
        minor,
        documentAttached: input.documentAttached,
        accepted: answers.onlineAcceptance,
      }),
    ),
  ];

  if (staff) {
    jobs.push(
      sendEmail(
        staffAlertEmail({
          to: staff,
          participant: `${answers.firstName} ${answers.lastName}`.trim(),
          email: answers.email,
          phone: answers.phone,
          reference: input.reference,
          labTitle: input.labTitle,
          createdAt: new Date().toISOString(),
          minor,
          documentAttached: input.documentAttached,
          accepted: answers.onlineAcceptance,
          archiveLink: `${input.origin}/dashboard/iscrizioni`,
        }),
      ),
    );
  }

  for (const result of await Promise.all(jobs)) {
    if (!result.sent && result.error !== 'EMAIL_NOT_CONFIGURED') {
      console.error('email iscrizione non inviata:', result.error);
    }
  }
}

export type DriveMirrorStallEmailInput = {
  reason: string;
  to?: string;
  volume?: string | null;
  pending?: number;
  lastCopyAt?: string | null;
  lastScanAt?: string | null;
  lastError?: string | null;
};

/** Invia l'avviso di copia ferma allo staff. Non lancia mai. */
export async function sendMirrorStallEmail(
  input: DriveMirrorStallEmailInput,
): Promise<SendResult> {
  const to = input.to || process.env.STAFF_EMAIL;
  if (!to) return { sent: false, error: 'STAFF_EMAIL_MISSING' };
  return sendEmail(
    mirrorStallEmail({
      to,
      reason: input.reason,
      volume: input.volume,
      pending: input.pending,
      lastCopyAt: input.lastCopyAt,
      lastScanAt: input.lastScanAt,
      lastError: input.lastError,
    }),
  );
}

export const sendDriveMirrorStallEmail = sendMirrorStallEmail;
export const sendBackupStallEmail = sendMirrorStallEmail;
export const sendDriveBackupStallEmail = sendMirrorStallEmail;
export const sendDriveStallEmail = sendMirrorStallEmail;
export const sendStallEmail = sendMirrorStallEmail;
export const sendCopyStallEmail = sendMirrorStallEmail;

export type DriveAgentUnreachableEmailInput = {
  error?: string | null;
  local?: boolean;
  to?: string;
};

/** Invia l'avviso di agente non raggiungibile allo staff. Non lancia mai. */
export async function sendAgentUnreachableEmail(
  input: DriveAgentUnreachableEmailInput = {},
): Promise<SendResult> {
  const to = input.to || process.env.STAFF_EMAIL;
  if (!to) return { sent: false, error: 'STAFF_EMAIL_MISSING' };
  return sendEmail(
    agentUnreachableEmail({ to, error: input.error, local: input.local }),
  );
}

export const sendDriveAgentUnreachableEmail = sendAgentUnreachableEmail;
export const sendAgentOfflineEmail = sendAgentUnreachableEmail;
export const sendDriveAgentOfflineEmail = sendAgentUnreachableEmail;
