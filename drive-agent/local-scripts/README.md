# Script locali dell'agente del drive

| File | Cosa fa |
| --- | --- |
| `uttf-ingest.cjs` | copia `Foto` e `Video` da `File Temp/Backup` dentro `Drive Under the Tower Factory`, passando dall'API di upload dell'agente così i file entrano nell'indice |
| `com.uttf.drive-ingest.plist` | LaunchAgent `com.uttf.drive-ingest`: avvia quel copia file al login e lo rilancia se esce con errore |
| `verify-drive.py` | confronta l'indice con il disco e con il backup |

Le copie installate girano da `~/Library/Application Support/UTTF/`, perché
launchd non legge dal volume esterno: dopo una modifica nel repo vanno ricopiate
lì. Nella stessa cartella installata stanno anche `drive-agent-root.sh`, che
ricava la radice del drive per l'agente, e `uttf-skip.json`, la lista dei
duplicati da saltare. Il Quick Tunnel sta in `../cloudflared/quick-tunnel.sh`;
il token Vercel vive solo in `vercel.env` sul Mac, mai nel repo.

## Installazione del job di ingest

Dal root del progetto:

```sh
mkdir -p "$HOME/Library/Application Support/UTTF"
cp drive-agent/local-scripts/uttf-ingest.cjs \
  "$HOME/Library/Application Support/UTTF/uttf-ingest.cjs"
sed -e "s|__HOME__|$HOME|g" -e "s|__NODE__|$(command -v node)|g" \
  drive-agent/local-scripts/com.uttf.drive-ingest.plist \
  > ~/Library/LaunchAgents/com.uttf.drive-ingest.plist
launchctl bootout gui/$(id -u)/com.uttf.drive-ingest 2>/dev/null
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.uttf.drive-ingest.plist
```

Il primo `bootout` serve se il job è già caricato: toglie la versione vecchia
prima di mettere la nuova. Se non c'è, l'errore «Could not find service» si può
ignorare.

## Ricaricare dopo una modifica

Dopo una modifica a `uttf-ingest.cjs` o al plist:

```sh
cp drive-agent/local-scripts/uttf-ingest.cjs \
  "$HOME/Library/Application Support/UTTF/uttf-ingest.cjs"
sed -e "s|__HOME__|$HOME|g" -e "s|__NODE__|$(command -v node)|g" \
  drive-agent/local-scripts/com.uttf.drive-ingest.plist \
  > ~/Library/LaunchAgents/com.uttf.drive-ingest.plist
launchctl bootout gui/$(id -u)/com.uttf.drive-ingest
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.uttf.drive-ingest.plist
```

Per avviare una corsa subito senza togliere il job:

```sh
launchctl kickstart -k gui/$(id -u)/com.uttf.drive-ingest
```

## Controlli

```sh
launchctl list | grep uttf                 # tre job: drive-agent, drive-quick-tunnel, drive-ingest
launchctl print gui/$(id -u)/com.uttf.drive-ingest | head -12   # state = running
tail -n 10 ~/Library/Logs/uttf-drive-ingest.log                 # avanzamento e FINE
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8787/api/health   # 200
```

Nel log una corsa buona finisce con `FINE: copiati=N saltati=M falliti=0`.
`da copiare adesso: 0` vuol dire che l'indice conosce già tutto.

## Se il job non compare in `launchctl list`

È successo il 20 novembre 2026: plist a posto, job «enabled», ma mai registrato
in launchd, quindi `Foto` e `Video` non entravano più nell'indice. In quel caso:

```sh
plutil -lint ~/Library/LaunchAgents/com.uttf.drive-ingest.plist   # deve dire OK
ls -l "$(command -v node)"                                       # il percorso deve esistere
launchctl bootout gui/$(id -u)/com.uttf.drive-ingest 2>/dev/null
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.uttf.drive-ingest.plist
launchctl print gui/$(id -u)/com.uttf.drive-ingest | head -6
```

Un `bootstrap` che risponde `Input/output error` di solito vuol dire che launchd
ha ancora in memoria uno stato rotto dello stesso job: `launchctl load -w` del
plist, poi `bootout` e `bootstrap` lo rimettono a posto.

Lo script ha un lock in `~/Library/Application Support/UTTF/uttf-ingest.lock`.
Se una corsa muore, il lock resta con il PID vecchio: al riavvio lo script vede
che il processo non esiste e lo toglie da solo, scrivendolo nel log.

## Cosa copia e quanto ci mette

- Sorgenti: `<volume>/File Temp/Backup/Foto` e `<volume>/File Temp/Backup/Video`.
- Destinazione: `<volume>/Drive Under the Tower Factory/Foto` e `.../Video`.
- Il volume si trova dall'UUID, non dal nome: macOS lo monta come
  `/Volumes/HIKSEMI 1` oppure `/Volumes/HIKSEMI`.
- I duplicati già individuati per hash si saltano leggendo `uttf-skip.json`
  nella stessa cartella (percorsi relativi, così valgono anche se il volume
  cambia nome).
- La velocità dipende dall'upload nell'agente: con `INGEST_CONCURRENCY=1` e
  anteprime video si sta sotto 1 MB/s. Per 100 GB vuol dire giorni.
- Dopo la copia l'indice si aggiorna al cron delle 2:00, oppure subito con
  `POST /api/drive/sync`.

## Disinstallazione

```sh
launchctl bootout gui/$(id -u)/com.uttf.drive-ingest
rm ~/Library/LaunchAgents/com.uttf.drive-ingest.plist
```
