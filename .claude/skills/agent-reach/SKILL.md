---
name: agent-reach
description: >
  Lettura in sola lettura del contenuto di varie piattaforme: ricerca, lettura
  di post, commenti, sottotitoli, quotazioni e offerte di lavoro.
  Usala quando l'utente nomina o incolla un link a: xiaohongshu, bilibili,
  Twitter/X, Reddit, YouTube (sottotitoli, trascrizioni), GitHub, V2EX, Xueqiu
  (azioni), LinkedIn/Boss (offerte), Instagram, Facebook, podcast Xiaoyuzhou;
  oppure quando dice "cercami / fammi vedere / leggimi questo link" e la ricerca
  o la lettura web che hai già non bastano, falliscono o non restituiscono il
  testo. Anche per installare, aggiungere o togliere una piattaforma, accedere o
  uscire, vedere lo stato, aggiornare o disinstallare Agent Reach.
  Non fa: pubblicare, commentare, mettere like, messaggi privati o qualsiasi
  scrittura; non accede al posto dell'utente e non chiede password.
  Per il contenuto pubblico usa prima gli strumenti che hai già; Reach copre i vuoti.
metadata:
  homepage: https://github.com/Panniantong/Agent-Reach
  version: "{{VERSION}}"
---

# Agent Reach

Un comando per leggere tutte le piattaforme: `agent-reach`. Sola lettura,
output predefinito: una riga di JSON.

## Scelta del percorso

1. **Prima controlla se Agent Reach MCP è già montato**: guarda se nella sessione
   ci sono già strumenti MCP `agent-reach` (`search`, `read`, `creator_inspect`,
   `people_resolve`, `trend_scan`, ...).
2. **MCP montato e copre la piattaforma → usa l'MCP**: chiama lo strumento e basta.
   Non dichiarare "uso la skill agent-reach", non leggere `references/*.md` e non
   lanciare `agent-reach` o `opencli` da terminale.
3. **MCP assente, oppure serve un canale locale/sessione privata non coperta → skill locale**:
   di' una volta "uso la skill agent-reach (canale X)", poi:
   - Per il contenuto pubblico usa prima i tuoi strumenti di ricerca/lettura (puoi
     aggiungere `site:dominio`). Verifica di avere davvero testo, commenti e
     sottotitoli: se bastano, rispondi senza installare canali e senza login.
   - Se i tuoi strumenti non bastano, o l'utente chiede un'azione interna al sito,
     usa Reach. Se non sai quali azioni e parametri esistono: `agent-reach channels`.
   - Canale già aggiunto (predefinito o via `add`): ricerca e lettura passano dallo
     strumento del sito. Canale non aggiunto: prova prima la pagina pubblica senza
     login; nel risultato `backend: public-web` dice che è quella la fonte.
     `--backend public-web` limita alla pagina pubblica; `--backend <backend>`
     impone lo strumento interno.
   - Il nome della piattaforma o il link servono solo a riconoscere la fonte: non
     fanno partire installazioni o login.
   - Riepilogo, guscio della pagina, conteggio commenti e elenco delle tracce dei
     sottotitoli **non** sono il testo, i commenti o i sottotitoli: dillo
     esplicitamente. Se l'utente salta il login, consegna comunque il pubblico.

```bash
agent-reach channels                      # azioni e parametri di ogni canale
agent-reach <canale> <azione> [parametri] # es: agent-reach xiaohongshu search "caffè" --limit 5
agent-reach read <link>                   # sceglie il canale dal link
```

## Risultati ed errori

- `ok: true` → il contenuto è in `items`, ognuno con `title / url / author / published_at / text`; i dati grezzi in `raw`.
- `ok: false` → guarda `error.code` e segui `error.hint`:

| error.code | cosa fare |
|---|---|
| `NEED_SETUP` | mancano dipendenze o chiavi. Segui il suggerimento `agent-reach add <canale>`; per le chiavi falle fornire all'utente e poi `agent-reach configure <key>` |
| `NEED_LOGIN` | tieni i risultati già ottenuti e di' che serve il login; `agent-reach login <canale>` apre il browser e l'utente accede da solo: non accedi mai al suo posto e non chiedi password |
| `UPSTREAM_BROKEN` | la piattaforma ha un problema momentaneo; `message` è la risposta originale. Di' quale piattaforma non funziona e il motivo probabile, senza citare i nomi degli strumenti; solo se il messaggio dice che lo strumento è vecchio, chiedi il permesso e lancia `agent-reach update` una volta; non riprovare in ciclo |
| `TIMEOUT` | guarda la fase fallita e lo stato (`agent-reach doctor --text`); non riprovare né riaprire finestre in ciclo |
| `RATE_LIMITED` | la piattaforma limita: Reach ha sospeso il canale. Aspetta `retry_after_seconds`, non cambiare backend |
| `PLATFORM_BLOCKED` | la piattaforma chiede una verifica (captcha/antibot). Fermati e lascia che l'utente la risolva sul sito ufficiale; non cambiare account né backend |
| `BUSY` | dopo 2 minuti il browser è ancora occupato, o l'utente ha una finestra di login aperta. Riprova più tardi o quando dice che ha finito; non chiudere finestre |
| `NOT_FOUND` | il contenuto non esiste: controlla link o ID |
| `BAD_INPUT` | parametri sbagliati: `agent-reach channels` mostra l'uso |

Con `PLATFORM_BLOCKED`, `RATE_LIMITED`, `NEED_LOGIN`, `BUSY` ferma il tentativo:
non cambiare account, backend o browser e non insistere. Un errore di rete o di
una singola macchina non significa "la piattaforma richiede il login".

## Login e browser dedicato

Tutti i canali browser usano un browser dedicato (CloakBrowser se disponibile,
altrimenti il Chrome locale), headless e senza finestre, che si chiude dopo 10
minuti di inattività e si riapre da solo. Le chiamate possono andare in parallelo
(anche da sotto-agenti): massimo 2 per piattaforma e 4 in totale, il resto va in
coda; tra due ricerche sulla stessa piattaforma passano almeno 10 secondi.

La prima volta su un sito, se il Chrome dell'utente ha l'estensione OpenCLI
collegata, il login di **quel solo sito** viene copiato una volta nel browser
dedicato; il browser originale non viene toccato. Se il login è scaduto o non c'è
niente da copiare, chiedi all'utente `agent-reach login <canale>`. Dettagli su
refresh, scelta della fonte e logout: [sessioni](references/sessions.md).

## Note per piattaforma

- xiaohongshu `read` restituisce solo la descrizione testuale: non dire di aver
  capito immagini o video.
- Boss: con `salary_encoded=true` non indovinare mai lo stipendio; apri il link
  dell'offerta con `read` per il valore leggibile.
- Cosa si ottiene dal pubblico e cosa aggiunge Reach: [limiti](references/capabilities.md).

## Canali

Canali `default` (installati da subito: bilibili, v2ex, github, youtube, web) e
canali `optional` (xiaohongshu, xueqiu, boss, xiaoyuzhou, linkedin, reddit) più
quelli `experimental` (twitter, facebook, instagram). `default` si può togliere:
dopo, un aggiornamento non lo rimette. La colonna di login è l'ingresso
all'autenticazione, non un requisito per leggere il pubblico.

## A installazione finita

Dopo `agent-reach setup`, mostra all'utente `result.installation_report.markdown`
così com'è: non aggiungere, togliere, riordinare o inventare saluti e tabelle.
Il report lo genera il programma.

## Quando l'utente vuole gestire Agent Reach

| L'utente dice | Tu esegui |
|---|---|
| aggiungi una piattaforma | `agent-reach add <canale>`, le dipendenze si installano da sole; digli solo cosa deve fare lui (login o chiave) |
| togli una piattaforma | `agent-reach remove <canale>` |
| login / login scaduto | `agent-reach login <canale>`: accede l'utente nella finestra che si apre |
| esci | `agent-reach logout <canale>` |
| vedi lo stato / cosa funziona | `agent-reach doctor --text`; per una prova reale `agent-reach check <canale> --text` |
| aggiorna | `agent-reach update` |
| disinstalla | prima `agent-reach uninstall --dry-run` da mostrare all'utente, poi `agent-reach uninstall` |
| fai usare Reach a un altro AI | `agent-reach skill link <cartella skill di quell'AI>`; `agent-reach skill` mostra dove sta adesso |
| un AI non deve avere la skill utente (solo per progetto) | `agent-reach skill unlink <cartella skill di quell'AI>`; dopo, setup e update non la rimettono |

Manutenzione, browser che non parte e disinstallazione:
[manutenzione](references/maintenance.md).

## Nuova versione disponibile

Se nel risultato compare `meta.update` c'è una versione nuova. Dillo una volta
per conversazione, in modo semplice e nella lingua dell'utente:

1. Di' che c'è una nuova versione (`meta.update.latest`).
2. Da `meta.update.notes` scegli 1-3 punti: cosa è cambiato.
3. Chiedi se aggiornare; solo dopo il sì esegui `agent-reach update`.

## Limiti invalicabili

- Solo lettura. Pubblicare, commentare, mettere like, messaggi privati: mai.
- Non accedi al posto dell'utente e non chiedi né mostri password, cookie o altre credenziali.
- Una ricerca normale non cambia dipendenze e non aggiorna niente da sola.

## Installazione (CLI)

Il pacchetto su PyPI chiamato `agent-reach` **non** è questo progetto: non
installarlo da lì. Usa solo il repository:

```bash
uv tool install "git+https://github.com/Panniantong/Agent-Reach"
agent-reach setup
```

Serve Python 3.10+ e `uv` (`curl -LsSf https://astral.sh/uv/install.sh | sh`).
