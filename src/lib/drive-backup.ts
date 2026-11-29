import type { DriveBackupStatus } from './drive-model';

/** Cosa dire allo staff sulla copia di sicurezza.
 * Sta fuori dalla pagina per poterlo testare: è la riga che deve accendere
 * l'allarme quando la copia resta ferma. */
export type BackupView = {
  tone: string;
  dot: string;
  label: string;
  detail: string;
};

export function backupView(backup: DriveBackupStatus): BackupView {
  if (!backup.configured) {
    return {
      tone: 'border-zinc-800 bg-zinc-900/25 text-zinc-300',
      dot: 'bg-zinc-500',
      label: 'non configurata',
      detail: 'Nessun disco di copia impostato per l’agente.',
    };
  }
  if (!backup.mounted) {
    return {
      tone: 'border-amber-500/30 bg-amber-500/10 text-amber-200',
      dot: 'bg-amber-400',
      label: 'disco non collegato',
      detail: `${backup.volume ?? 'Il disco di copia'} non è montato: la copia riparte da sola quando lo colleghi.`,
    };
  }
  // L'agente dice da sé quando la copia è ferma: coda che non si svuota,
  // scansione che non gira, errore che non si risolve.
  if (backup.stallReason) {
    return {
      tone: 'border-red-500/30 bg-red-500/10 text-red-300',
      dot: 'bg-red-400',
      label: 'copia ferma',
      detail: `${backup.stallReason}: controlla il disco e l’agente.`,
    };
  }
  if (backup.lastError) {
    return {
      tone: 'border-red-500/30 bg-red-500/10 text-red-300',
      dot: 'bg-red-400',
      label: 'copie ferme',
      detail: 'L’ultima copia è fallita: il dettaglio è qui sotto.',
    };
  }
  return {
    tone: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200',
    dot: 'bg-emerald-400',
    label: 'disco collegato',
    detail: `Copia attiva su ${backup.volume ?? 'disco di copia'}.`,
  };
}
