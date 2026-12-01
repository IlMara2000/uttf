#!/usr/bin/env node
// Measures Cumulative Layout Shift (CLS) on a list of routes using headless Chrome.
// Usage:
//   node scripts/measure-cls.mjs --base http://127.0.0.1:3001 --routes /,/cookie,/team,/feed,/labs,/labs/graffiti --threshold 0.05 --widths 390,1440
// Exits 0 if every route/width is within threshold, 1 otherwise.
// Requires a Chrome/Chromium binary (auto-detected or CHROME_BIN env).

import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import WebSocket from 'ws';

function parseArgs(argv) {
  const out = { base: 'http://127.0.0.1:3001', routes: ['/', '/cookie', '/team', '/feed', '/labs', '/labs/graffiti'], threshold: 0.05, widths: [390, 1440], settleMs: 20000 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--base') out.base = argv[++i];
    else if (a === '--routes') out.routes = argv[++i].split(',').map(s => s.trim()).filter(Boolean);
    else if (a === '--threshold') out.threshold = parseFloat(argv[++i]);
    else if (a === '--widths') out.widths = argv[++i].split(',').map(s => parseInt(s.trim(), 10)).filter(n => !Number.isNaN(n));
    else if (a === '--settle') out.settleMs = parseInt(argv[++i], 10);
  }
  return out;
}

function findChrome() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
  const candidates = [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ];
  // eslint-disable-next-line no-undef
  const { existsSync } = require('node:fs');
  for (const c of candidates) if (existsSync(c)) return c;
  return null;
}

const args = parseArgs(process.argv.slice(2));
const chromeBin = findChrome();
if (!chromeBin) {
  console.error('Chrome/Chromium binary not found. Set CHROME_BIN.');
  process.exit(2);
}

const PORT = 9224;
const chrome = spawn(chromeBin, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  '--user-data-dir=/tmp/cls-ci-profile',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-gpu',
], { stdio: 'ignore' });

let version = null;
for (let i = 0; i < 40; i++) {
  try {
    const res = await fetch(`http://127.0.0.1:${PORT}/json/version`);
    version = await res.json();
    break;
  } catch { await sleep(500); }
}
if (!version) { console.error('Chrome did not start'); chrome.kill(); process.exit(2); }

const ws = new WebSocket(version.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.on('open', resolve); ws.on('error', reject); });

let msgId = 0;
const pending = new Map();
ws.on('message', (data) => {
  const msg = JSON.parse(data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
});
function send(method, params = {}) {
  return new Promise((resolve) => { const id = ++msgId; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
}
const { result: { targetId } } = await send('Target.createTarget', { url: 'about:blank' });
const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
function cdp(method, params = {}) {
  return new Promise((resolve) => { const id = ++msgId; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params, sessionId })); });
}
await cdp('Page.enable');
await cdp('Runtime.enable');

const OBSERVER_SRC = `
  window.__cls = 0;
  try {
    const po = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!entry.hadRecentInput) window.__cls += entry.value;
      }
    });
    po.observe({ type: 'layout-shift', buffered: true });
  } catch (e) { window.__clsErr = String(e); }
`;

const failures = [];
const results = [];

for (const width of args.widths) {
  const height = width === 390 ? 844 : 900;
  await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });

  for (const route of args.routes) {
    const url = args.base.replace(/\/$/, '') + route;
    await cdp('Page.addScriptToEvaluateOnNewDocument', { source: OBSERVER_SRC });
    await cdp('Page.navigate', { url });
    await sleep(args.settleMs);

    // poll until CLS stabilizes
    let prev = -1;
    for (let i = 0; i < 5; i++) {
      await sleep(2000);
      const { result: { result: r } } = await cdp('Runtime.evaluate', { expression: 'window.__cls || 0', returnByValue: true });
      if (r.value === prev) break;
      prev = r.value;
    }
    const { result: { result: r } } = await cdp('Runtime.evaluate', { expression: 'window.__cls || 0', returnByValue: true });
    const cls = Number(r.value) || 0;
    const ok = cls <= args.threshold;
    results.push({ route, width, cls, ok });
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${route} @ ${width}px  CLS=${cls.toFixed(4)} (threshold ${args.threshold})`);
    if (!ok) failures.push({ route, width, cls });
  }
}

ws.close();
chrome.kill();

console.log('\n=== CLS summary ===');
for (const r of results) console.log(`${r.route} @ ${r.width}: ${r.cls.toFixed(4)} ${r.ok ? 'OK' : 'OVER'}`);

if (failures.length) {
  console.error(`\n${failures.length} route/width exceeded CLS threshold ${args.threshold}:`);
  for (const f of failures) console.error(`  ${f.route} @ ${f.width}px = ${f.cls.toFixed(4)}`);
  process.exit(1);
}
console.log('\nAll routes within CLS threshold.');
process.exit(0);
