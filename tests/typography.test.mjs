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
 * L'apostrofo dritto è segnalato solo quando separa due lettere (`dell'altro`) o
 * chiude una parola (`un po'`, `un po'.`): così non scatta sulle virgolette che
 * delimitano un frammento di codice dentro una stringa (`WHERE nome = 'x'`).
 * Per i puntini basta la sequenza «...», che nei testi non ha altri usi.
 */

const RADICE = fileURLToPath(new URL('../', import.meta.url));
const CARTELLE = ['src'];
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

/** Elenca i sorgenti applicativi, escludendo test, definizioni e build. */
function sorgenti(cartella) {
  const trovati = [];
  for (const voce of fs.readdirSync(cartella, { withFileTypes: true })) {
    if (voce.name.startsWith('.') || voce.name === 'node_modules') continue;
    const percorso = path.join(cartella, voce.name);
    if (voce.isDirectory()) trovati.push(...sorgenti(percorso));
    else if (/\.tsx?$/.test(voce.name) && !/\.test\.tsx?$/.test(voce.name) && !voce.name.endsWith('.d.ts')) {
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
});

test('I testi visibili usano ’ e … e non apostrofi dritti o tre punti', () => {
  const problemi = [];
  for (const cartella of CARTELLE) {
    for (const file of sorgenti(path.join(RADICE, cartella))) {
      const relativo = path.relative(RADICE, file);
      const sorgente = fs.readFileSync(file, 'utf8');
      for (const v of violazioni(sorgente, file)) {
        problemi.push(`${relativo}:${v.riga} ${v.regola} in «${estratto(v.testo)}»: ${suggerimento(v.regola)}`);
      }
    }
  }
  assert.deepEqual(problemi, [], `\n${problemi.join('\n')}\n`);
});
