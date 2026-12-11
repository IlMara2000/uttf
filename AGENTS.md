<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Checklist di verifica

Stato verificato il 10 dicembre 2026. Prima di dire che una modifica è pronta, esegui i controlli della sezione che tocchi.

### 1. Comandi

```sh
npm run dev     # Next.js su http://127.0.0.1:3001 (porta fissa, host 127.0.0.1)
npm run lint    # eslint, 0 errori
npm test        # node --test tests/*.test.mjs, 146 test, 0 fail (~10 s)
npm run build   # next build
```

Test mirati: `npm run test:e2e-passport`, `npm run test:nota-lobby`.

Il dev server legge `.env.local` (e `.env.production.local` in build): dopo una modifica ai file env va riavviato.

### 2. Rotte pubbliche

Devono rispondere `200` in produzione su `https://uttf.vercel.app`:

```text
/  /bio  /bio/contatti  /bio/socials  /galleria  /labs  /labs/[slug]  /feed
/feed/recensioni  /team  /impresa  /privacy  /terms  /cookie  /accessibilita
/stream  /passaporto  /passaporto/registrazione  /login  /api/health
```

Controllo rapido:

```sh
for p in / /bio /galleria /labs /feed /privacy /passaporto /api/health; do
  printf '%-16s %s\n' "$p" "$(curl -s -o /dev/null -w '%{http_code}' https://uttf.vercel.app$p)"
done
```

Le aree staff senza sessione rispondono `307` verso `/login?next=...`: `/dashboard`, `/dashboard/iscrizioni`, `/dashboard/outputs`, `/dashboard/passaporti`, `/dashboard/drive`, `/drive`, `/admin/team`.

### 3. Tunnel del drive

L'agente ascolta su `127.0.0.1:8787`; il sito lo raggiunge da un Quick Tunnel Cloudflare, quindi l'URL cambia a ogni riavvio.

```sh
launchctl list | grep uttf                                   # tre job: drive-agent, drive-quick-tunnel, drive-ingest
cat ~/.cloudflared/uttf-drive-quick.url                       # URL corrente
curl -s -o /dev/null -w '%{http_code}\n' "$(cat ~/.cloudflared/uttf-drive-quick.url)/api/health"   # 200
tail -n 20 ~/Library/Logs/uttf-drive-tunnel.out.log           # "Supabase: URL agente aggiornato"
```

Lo script installato è `~/Library/Application Support/UTTF/drive-quick-tunnel.sh`. Dopo una modifica nel repo va ricopiato lì e il job va riavviato con `launchctl kickstart -k gui/$(id -u)/com.uttf.drive-quick-tunnel`.

L'URL viene scritto su Supabase con la RPC `set_drive_agent_url(token, url)`: il Mac tiene solo `SUPABASE_URL`, `SUPABASE_ANON_KEY` e `DRIVE_AGENT_TOKEN` in `~/Library/Application Support/UTTF/supabase.env` (permessi 600), mai la chiave service role. La RPC accetta solo URL `https://<nome>.trycloudflare.com`. Dettagli in `drive-agent/cloudflared/README.md`.

### 4. Migrazioni

Le migrazioni stanno in `supabase/migrations/` (18 file; l'ultima è `20261210120000_drive_agent_url_token.sql`) e non si applicano da sole: vanno eseguite sul progetto `oieqtrfeoyfabyjirrqa`.

Si applicano con la Management API e il token in `~/Library/Application Support/UTTF/supabase-pat.env` (permessi 600, scade il 17 dicembre 2026):

```sh
T=$(sed -n 's/^SUPABASE_ACCESS_TOKEN=//p' "$HOME/Library/Application Support/UTTF/supabase-pat.env")
curl -s -o /dev/null -w '%{http_code}\n' \
  -X POST "https://api.supabase.com/v1/projects/oieqtrfeoyfabyjirrqa/database/query" \
  -H "Authorization: Bearer $T" -H 'Content-Type: application/json' \
  -d '{"query":"select 1"}'   # 201 = eseguito
```

Un `403` significa token di un altro account. Gli escape si raddoppiano passando in JSON: dopo una migrazione controlla `prosrc` della funzione per vedere il SQL reale.

### 5. Deploy

Un push su `main` avvia il deploy di produzione Vercel. Deve finire `READY` e `https://uttf.vercel.app` deve rispondere `200`. Token e ID del progetto sono in `~/Library/Application Support/UTTF/vercel.env` (fuori dal repo).

### 6. Ingest del drive (`com.uttf.drive-ingest`)

Copia `Foto` e `Video` da `File Temp/Backup` dentro `Drive Under the Tower Factory`, passando dall'API dell'agente: è così che quelle cartelle entrano nell'indice. Senza questo job l'indice resta ai soli file già in `Documenti` e simili. È successo dal 20 novembre al 10 dicembre 2026, perché il job non era registrato in launchd.

Il plist è nel repo: `drive-agent/local-scripts/com.uttf.drive-ingest.plist`. Istruzioni complete in `drive-agent/local-scripts/README.md`.

```sh
# controllo: devono comparire tre job e lo stato deve essere running
launchctl list | grep uttf
launchctl print gui/$(id -u)/com.uttf.drive-ingest | head -8
tail -n 10 ~/Library/Logs/uttf-drive-ingest.log     # "FINE: copiati=N …" a coda vuota
```

Installazione o ricarica dopo una modifica (dal root del progetto):

```sh
cp drive-agent/local-scripts/uttf-ingest.cjs \
  "$HOME/Library/Application Support/UTTF/uttf-ingest.cjs"
sed -e "s|__HOME__|$HOME|g" -e "s|__NODE__|$(command -v node)|g" \
  drive-agent/local-scripts/com.uttf.drive-ingest.plist \
  > ~/Library/LaunchAgents/com.uttf.drive-ingest.plist
launchctl bootout gui/$(id -u)/com.uttf.drive-ingest 2>/dev/null
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.uttf.drive-ingest.plist
launchctl kickstart -k gui/$(id -u)/com.uttf.drive-ingest   # corsa subito
```

Se il job manca da `launchctl list`, il plist è a posto ma launchd non lo conosce: `bootout`, poi `bootstrap`. Un `Input/output error` al `bootstrap` vuol dire che launchd ha in memoria uno stato rotto: `launchctl load -w` del plist, poi `bootout` e `bootstrap`.

Il job copia con `INGEST_CONCURRENCY=1`, perché ogni file passa dall'agente che calcola hash e anteprima: sotto 1 MB/s, quindi 100 GB richiedono giorni. L'indice si aggiorna al cron delle 2:00 o con `POST /api/drive/sync`.
