import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

/**
 * Controllo tipografico dei testi visibili.
 *
 * I testi dell'app usano l'apostrofo tipografico «’» e i puntini di sospensione
 * «…», non l'apostrofo dritto «'» né tre punti «...». Il controllo legge i
 * sorgenti con il parser di TypeScript, quindi considera solo i testi che
 * finiscono davvero sotto gli occhi dell'utente: valori delle stringhe, template
 * literal e testo JSX. Commenti, identificatori, percorsi di import e regex non
 * sono testi e vengono ignorati.
 *
 * Oltre ai sorgenti TypeScript il controllo legge i fogli di stile di `src/`:
 * lì l'unico testo mostrato è il valore di `content`, mentre selettori, altre
 * proprietà, URL e commenti restano codice e vengono ignorati.
 *
 * Infine controlla gli SVG di `public/`: il testo dentro `<text>` (compresi i
 * `<tspan>` annidati) e gli attributi `aria-label` sono gli unici contenuti
 * leggibili, mentre forme, stili, commenti e gli altri attributi restano fuori.
 *
 * L'apostrofo dritto è segnalato solo quando separa due lettere (`dell'altro`) o
 * chiude una parola (`un po'`, `un po'.`): così non scatta sulle virgolette che
 * delimitano un frammento di codice dentro una stringa (`WHERE nome = 'x'`).
 * Per i puntini basta la sequenza «...», che nei testi non ha altri usi.
 */

const RADICE = fileURLToPath(new URL('../', import.meta.url));
const CARTELLE = ['src'];
const SORGENTI = /\.tsx?$/;
const FOGLI_DI_STILE = /\.css$/;
const GRAFICA = /\.svg$/;
const APOSTROFO = /\p{L}'\p{L}|\p{L}'(?=[\s.,;:!?…»)\]])/u;
const PUNTINI = /\.\.\./;

/**
 * Vero se la stringa contiene un apostrofo dritto usato come punteggiatura.
 * A fine stringa resta il dubbio con le virgolette di un frammento di codice
 * (`WHERE nome = 'x'`): lì si guarda se compaiono altre virgolette dritte.
 */
function apostrofoDritto(valore) {
  if (APOSTROFO.test(valore)) return true;
  const virgolette = (valore.match(/'/g) ?? []).length;
  return /\p{L}'$/u.test(valore) && virgolette === 1;
}

/** Elenca i file applicativi con l'estensione richiesta, escludendo test, definizioni e build. */
function sorgenti(cartella, estensione) {
  const trovati = [];
  for (const voce of fs.readdirSync(cartella, { withFileTypes: true })) {
    if (voce.name.startsWith('.') || voce.name === 'node_modules') continue;
    const percorso = path.join(cartella, voce.name);
    if (voce.isDirectory()) trovati.push(...sorgenti(percorso, estensione));
    else if (estensione.test(voce.name) && !/\.test\.tsx?$/.test(voce.name) && !voce.name.endsWith('.d.ts')) {
      trovati.push(percorso);
    }
  }
  return trovati;
}

/** Vero se la stringa è un percorso di modulo, non un testo mostrato. */
function percorsoDiModulo(nodo) {
  const padre = nodo.parent;
  if (!padre) return false;
  if (ts.isImportDeclaration(padre) || ts.isExportDeclaration(padre) || ts.isExternalModuleReference(padre)) {
    return true;
  }
  if (ts.isLiteralTypeNode(padre)) return true;
  if (ts.isCallExpression(padre)) {
    return /^(require|import)$/.test(padre.expression.getText());
  }
  return false;
}

/** Testo leggibile per il messaggio di errore. */
function estratto(valore) {
  const pulito = valore.replace(/\s+/g, ' ').trim();
  return pulito.length > 70 ? `${pulito.slice(0, 67)}…` : pulito;
}

/** Cerca le violazioni in un sorgente e restituisce `{ riga, testo, regola }`. */
function violazioni(sorgente, nomeFile = 'prova.tsx') {
  const file = ts.createSourceFile(
    nomeFile,
    sorgente,
    ts.ScriptTarget.Latest,
    true,
    nomeFile.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const trovate = [];
  const controlla = (valore, nodo) => {
    const riga = file.getLineAndCharacterOfPosition(nodo.getStart(file)).line + 1;
    if (apostrofoDritto(valore)) trovate.push({ riga, testo: valore, regola: 'apostrofo dritto' });
    if (PUNTINI.test(valore)) trovate.push({ riga, testo: valore, regola: 'tre punti al posto di …' });
  };
  const visita = nodo => {
    if (ts.isStringLiteral(nodo) || ts.isNoSubstitutionTemplateLiteral(nodo)) {
      if (!percorsoDiModulo(nodo)) controlla(nodo.text, nodo);
    } else if (ts.isTemplateExpression(nodo)) {
      for (const parte of nodo.templateSpans) controlla(parte.literal.text, parte.literal);
    } else if (ts.isJsxText(nodo)) {
      controlla(nodo.text, nodo);
    }
    ts.forEachChild(nodo, visita);
  };
  visita(file);
  return trovate;
}

/** Sostituisce il contenuto con spazi, conservando a capo e lunghezza. */
const spazio = testo => testo.replace(/[^\n]/g, ' ');

/**
 * Cerca le violazioni nei testi mostrati dal CSS. Solo il valore di `content`
 * arriva all'utente: i commenti diventano spazi (così i numeri di riga restano
 * corretti) e gli URL dentro `url(...)` vengono svuotati, perché sono percorsi.
 */
function violazioniCss(sorgente) {
  const senzaCommenti = sorgente.replace(/\/\*[\s\S]*?\*\//g, spazio);
  const trovate = [];
  const dichiarazione = /(?:^|[;{}])\s*content\s*:([^;{}]*)/gi;
  const stringa = /(["'])((?:\\.|(?!\1)[^\\])*)\1/g;
  let trovata;
  while ((trovata = dichiarazione.exec(senzaCommenti))) {
    const inizio = trovata.index + trovata[0].length - trovata[1].length;
    const valore = trovata[1].replace(/url\([^)]*\)/gi, url => ' '.repeat(url.length));
    let testo;
    while ((testo = stringa.exec(valore))) {
      const contenuto = testo[2].replace(/\\(["'\\])/g, '$1');
      const riga = senzaCommenti.slice(0, inizio + testo.index).split('\n').length;
      if (apostrofoDritto(contenuto)) trovate.push({ riga, testo: contenuto, regola: 'apostrofo dritto' });
      if (PUNTINI.test(contenuto)) trovate.push({ riga, testo: contenuto, regola: 'tre punti al posto di …' });
    }
  }
  return trovate;
}

/**
 * Cerca le violazioni nei testi mostrati dagli SVG. Contano solo il contenuto
 * di `<text>` (con i `<tspan>` che contiene) e il valore di `aria-label`: i tag
 * di forma, gli attributi di stile e i blocchi `<style>` non sono testo, quindi
 * vengono neutralizzati o ignorati.
 */
function violazioniSvg(sorgente) {
  const pulito = sorgente
    .replace(/<!--[\s\S]*?-->/g, spazio)
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, spazio);
  const trovate = [];
  const segnala = (valore, indice) => {
    const riga = pulito.slice(0, indice).split('\n').length;
    if (apostrofoDritto(valore)) trovate.push({ riga, testo: valore, regola: 'apostrofo dritto' });
    if (PUNTINI.test(valore)) trovate.push({ riga, testo: valore, regola: 'tre punti al posto di …' });
  };
  const elemento = /(<text\b(?:"[^"]*"|'[^']*'|[^>"'])*>)([\s\S]*?)<\/text\s*>/gi;
  let testo;
  while ((testo = elemento.exec(pulito))) {
    const inizio = testo.index + testo[1].length;
    const contenuto = testo[2].replace(/<[^>]*>/g, tag => ' '.repeat(tag.length)).trim();
    if (contenuto) segnala(contenuto, inizio);
  }
  const etichetta = /\baria-label\s*=\s*(["'])([\s\S]*?)\1/gi;
  let attributo;
  while ((attributo = etichetta.exec(pulito))) {
    const valore = attributo[2];
    if (valore.trim()) segnala(valore, attributo.index + attributo[0].length - valore.length - 1);
  }
  return trovate;
}

const suggerimento = regola =>
  regola === 'apostrofo dritto' ? 'usa l’apostrofo tipografico ’' : 'usa i puntini di sospensione …';

test('Il controllo riconosce apostrofi dritti e tre punti nei testi visibili', () => {
  const casiSporchi = [
    ['const a = "dell\'altro";', 'stringa'],
    ['const b = "un po\' di te";', 'apostrofo a fine parola'],
    ['const c = "Attendi...";', 'tre punti'],
    ['export const C = () => <p>l\'utente arriva...</p>;', 'testo JSX'],
    ['const d = `ciao all\'utente`;', 'template literal'],
  ];
  for (const [sorgente, caso] of casiSporchi) {
    assert.ok(violazioni(sorgente).length > 0, `non segnalato: ${caso}`);
  }

  const casiPuliti = [
    'export const a = "dell’altro…";',
    '// il commento con l\'apostrofo dritto...',
    'const re = /^[\\p{L}\'’\\-]{2,30}$/u;',
    'import x from "./un-modulo";',
    'const sql = "WHERE nome = \'x\'";',
  ];
  for (const sorgente of casiPuliti) {
    assert.deepEqual(violazioni(sorgente), [], `falso positivo su: ${sorgente}`);
  }

  const fogliSporchi = [
    ['.staff::before { content: "dell\'arte"; }', 'testo dal CSS'],
    ['.staff::after { content: "Attendi..."; }', 'tre punti dal CSS'],
  ];
  for (const [sorgente, caso] of fogliSporchi) {
    assert.ok(violazioniCss(sorgente).length > 0, `non segnalato: ${caso}`);
  }

  const fogliPuliti = [
    '.staff { justify-content: center; }',
    '.staff::before { content: "dell’arte…"; }',
    '.staff::before { content: ""; }',
    '.staff::before { content: url("foto...png"); }',
    '/* l\'apostrofo dritto... nei commenti non conta */\n.staff { color: red; }',
  ];
  for (const sorgente of fogliPuliti) {
    assert.deepEqual(violazioniCss(sorgente), [], `falso positivo su: ${sorgente}`);
  }

  const graficheSporche = [
    ['<svg><text x="1">dell\'arte...</text></svg>', 'testo dentro <text>'],
    ['<svg aria-label="Foto dell\'autore...">', 'aria-label'],
  ];
  for (const [sorgente, caso] of graficheSporche) {
    assert.ok(violazioniSvg(sorgente).length > 0, `non segnalato: ${caso}`);
  }

  const grafichePulite = [
    '<svg><path d="M0 0l1...2" fill="#fff"/></svg>',
    '<svg aria-label="Foto dell’autore…"><text>UTTF TEAM</text></svg>',
    '<!-- l\'apostrofo dritto... nei commenti non conta --><svg><text>UTTF TEAM</text></svg>',
    '<svg><style>.a{content:"dell\'arte..."}</style></svg>',
  ];
  for (const sorgente of grafichePulite) {
    assert.deepEqual(violazioniSvg(sorgente), [], `falso positivo su: ${sorgente}`);
  }
});

test('I testi visibili usano ’ e … e non apostrofi dritti o tre punti', () => {
  const problemi = [];
  const gruppi = [
    { cartelle: CARTELLE, estensione: SORGENTI, cerca: violazioni },
    { cartelle: CARTELLE, estensione: FOGLI_DI_STILE, cerca: violazioniCss },
    { cartelle: ['public'], estensione: GRAFICA, cerca: violazioniSvg },
  ];
  for (const { cartelle, estensione, cerca } of gruppi) {
    for (const cartella of cartelle) {
      for (const file of sorgenti(path.join(RADICE, cartella), estensione)) {
        const relativo = path.relative(RADICE, file);
        const sorgente = fs.readFileSync(file, 'utf8');
        for (const v of cerca(sorgente, file)) {
          problemi.push(`${relativo}:${v.riga} ${v.regola} in «${estratto(v.testo)}»: ${suggerimento(v.regola)}`);
        }
      }
    }
  }
  assert.deepEqual(problemi, [], `\n${problemi.join('\n')}\n`);
});
