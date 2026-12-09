This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Sicurezza e accesso staff

Le migrazioni in `supabase/migrations/` contengono le correzioni applicate a UTTF HUB.
`authorized_users` è la fonte dei ruoli `staff` e `admin`; rimuovere una persona
revoca l'accesso ai dati anche se il suo token Auth non è ancora scaduto.
L'area `/admin` è riservata agli amministratori. Autorizzare un indirizzo non crea
un account Auth e non invia automaticamente un invito.

Il bucket `factory-assets` deve rimanere **privato**. Le pubblicazioni sotto
`publications/` sono servite da `/api/publications/media/<file>`, che firma la
lettura lato server e restituisce l'immagine con cache lunga: il browser non vede
URL firmati e l'optimizer di `next/image` può ridimensionarla; `notes/` e
`uploads/` restano riservati allo staff. Gli allegati esistenti non sono stati
eliminati: i vecchi URL pubblici non sono più il percorso di download.
Non salvare URL firmati temporanei nel database; salvare il percorso dell'oggetto.

Le migrazioni presuppongono lo schema CRM esistente. I file SQL nella radice
sono script di configurazione storici, non un bootstrap completo del database.
Non riabilitare le vecchie policy permissive dopo le migrazioni.

Controlli: `npm test`, `npm run lint`, `npm run build`, `npm audit`.
Le chiavi server vanno nelle variabili d'ambiente, mai in variabili `NEXT_PUBLIC_`.

## Passaporto Digitale

Tre superfici sullo stesso database Supabase: gestionale (`/dashboard/passaporti`),
passaporto utente (`/passaporto`) e portale imprese (`/impresa`).

1. Applica `supabase/migrations/20261209120000_digital_passport.sql`.
2. Imposta `PASSPORT_SESSION_SECRET` (consigliato) e le variabili email gia usate dal sito
   (`EMAIL_API_KEY`, `EMAIL_FROM`).
3. Crea il primo evento e i primi account impresa da `/dashboard/passaporti`
   (la creazione richiede il ruolo `admin`).

Senza provider email, in produzione il login dell'utente risponde 503; in sviluppo il
codice compare nella risposta dell'API. Gli account impresa vengono creati solo
dall'amministrazione UTTF.

La history remota è allineata ai file locali: `supabase db push` applica solo le
migrazioni ancora pendenti e non riapplica quelle già eseguite.

- Le versioni locali che non coincidevano sono state rinominate con la versione
  effettivamente registrata in remoto (`security_hardening`, `staff_crm_access` e
  le sette migrazioni delle prenotazioni).
- `drive_index`, `newsletter_consent` e `registration_declined_status` erano già
  applicate senza riga di history: ora la riga esiste con la versione locale.
- `drop_booking_settings`, `drive_alert_state` e `drive_alert_outcome` non erano
  applicate; hanno una versione successiva a `20261209120000`, così `db push` le
  applica in ordine senza `--include-all`.

Restano righe remote senza file locale (`add_profile_account_color`,
`add_link_in_bio`, `editable_*`, `google_calendar_tables`, `booking_*`). Sono
migrazioni vecchie già eseguite: non bloccano `db push` e non vanno rinominate.
Per ricostruire un database da zero servirebbe un file locale per ognuna.

### Controllo end-to-end del Passaporto

Prerequisiti: `.env.local` con URL, chiave anon e service role; server di sviluppo
attivo con `npm run dev`. Poi:

```sh
npm run test:e2e-passport
```

Lo script crea staff, impresa, evento e utente temporanei, controlla registrazione,
QR, codici monouso, timbri, consensi, area admin e cancellazione, quindi rimuove
tutto quello che ha creato. Richiede `NODE_ENV=development` senza provider email,
perché il login restituisce il codice `devCode`.
`E2E_BASE_URL` cambia l'indirizzo del server (default `http://127.0.0.1:3001`).

Lo script si ferma prima di toccare i dati se il server non è locale
(`127.0.0.1`, `localhost`, `::1`) o se il progetto Supabase è quello di produzione.
Lo sviluppo locale usa lo stesso progetto Supabase della produzione, quindi il
comando qui sotto richiede la variabile; senza, lo script esce con codice 1 prima
di creare dati. Il valore deve essere il ref esatto del progetto, non `1`.

```sh
E2E_ALLOW_PRODUCTION=oieqtrfeoyfabyjirrqa npm run test:e2e-passport
```

## Hook pre-commit

Dopo il clone abilita il controllo che blocca il commit di file di credenziali (`.env*`, `*.pem`, `*.key`, `*.p12`, `id_rsa`, `secrets`/`credentials`):

```sh
./scripts/install-hooks.sh
```
