import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

/**
 * Su Hobby Vercel accetta solo cron che girano una volta al giorno: un'espressione
 * più frequente fa fallire il deploy. Il controllo non si limita a cercare `*`
 * nell'ora, ma simula 40 giorni di calendario e conta le esecuzioni per giorno.
 */

const config = JSON.parse(
  fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'),
);

function parseField(text, min, max) {
  const values = new Set();
  for (const part of text.split(',')) {
    const [rangeText, stepText] = part.split('/');
    const step = stepText === undefined ? 1 : Number(stepText);
    assert.ok(Number.isInteger(step) && step >= 1, `passo non valido: ${part}`);

    let from;
    let to;
    if (rangeText === '*') {
      from = min;
      to = max;
    } else if (rangeText.includes('-')) {
      [from, to] = rangeText.split('-').map(Number);
    } else {
      from = Number(rangeText);
      to = from;
    }
    assert.ok(
      Number.isInteger(from) &&
        Number.isInteger(to) &&
        from >= min &&
        to <= max &&
        from <= to,
      `campo fuori intervallo: ${part}`,
    );
    for (let value = from; value <= to; value += step) values.add(value);
  }
  return values;
}

function parseCron(expression) {
  const parts = expression.trim().split(/\s+/);
  assert.equal(parts.length, 5, `cron non valido: ${expression}`);
  const [minute, hour, dom, month, dow] = parts;

  const days = parseField(dow, 0, 7);
  // Nel cron la domenica è 0 oppure 7.
  if (days.delete(7)) days.add(0);

  return {
    minute: parseField(minute, 0, 59),
    hour: parseField(hour, 0, 23),
    dom: parseField(dom, 1, 31),
    month: parseField(month, 1, 12),
    dow: days,
    domAny: dom === '*',
    dowAny: dow === '*',
  };
}

function matches(date, cron) {
  if (!cron.minute.has(date.getUTCMinutes())) return false;
  if (!cron.hour.has(date.getUTCHours())) return false;
  if (!cron.month.has(date.getUTCMonth() + 1)) return false;

  const domOk = cron.dom.has(date.getUTCDate());
  const dowOk = cron.dow.has(date.getUTCDay());
  // Come il cron classico: con giorno del mese e giorno della settimana
  // entrambi vincolati basta uno dei due; altrimenti vale quello vincolato.
  if (cron.domAny && cron.dowAny) return true;
  if (cron.domAny) return dowOk;
  if (cron.dowAny) return domOk;
  return domOk || dowOk;
}

function runsPerDay(expression, days = 40) {
  const cron = parseCron(expression);
  const start = Date.parse('2026-01-01T00:00:00Z');
  const counts = new Map();

  for (let minute = 0; minute < days * 24 * 60; minute += 1) {
    const at = new Date(start + minute * 60 * 1000);
    if (!matches(at, cron)) continue;
    const day = at.toISOString().slice(0, 10);
    counts.set(day, (counts.get(day) ?? 0) + 1);
  }
  return counts;
}

test('vercel.json ha almeno un cron e ogni voce ha path e schedule', () => {
  assert.ok(Array.isArray(config.crons) && config.crons.length > 0);
  for (const job of config.crons) {
    assert.equal(typeof job.path, 'string');
    assert.match(job.path, /^\//);
    assert.equal(typeof job.schedule, 'string');
  }
});

test('nessun cron di vercel.json gira più di una volta al giorno', () => {
  for (const job of config.crons) {
    const counts = runsPerDay(job.schedule);
    assert.ok(
      counts.size > 0,
      `${job.path}: la schedule ${job.schedule} non parte mai nei 40 giorni di prova`,
    );
    for (const [day, count] of counts) {
      assert.ok(
        count <= 1,
        `${job.path}: ${count} esecuzioni il ${day} con ${job.schedule} (Hobby ne accetta una al giorno)`,
      );
    }
  }
});
