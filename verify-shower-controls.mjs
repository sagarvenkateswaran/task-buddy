// Morning routine: timed shower touch Done / Skip shower / Back checks (Playwright, real timers shortened)
import { chromium } from '/workspace/routine-app-store/node_modules/playwright/index.mjs';
import http from 'http';
import fs from 'fs';
import path from 'path';

const ROOT = '/workspace/voice-steps';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png' };
const srv = http.createServer((req, resp) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  const fp = path.join(ROOT, u.pathname);
  if (fs.existsSync(fp) && fs.statSync(fp).isFile()) { resp.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream' }); fs.createReadStream(fp).pipe(resp); }
  else { resp.writeHead(404); resp.end(); }
});
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const BASE = 'http://127.0.0.1:' + srv.address().port;
let passed = 0, failed = 0;
const assert = (c, m) => { if (c) { passed++; console.log('  PASS:', m); } else { failed++; console.error('  FAIL:', m); } };
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });

async function open(which) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.on('pageerror', e => console.error('  pageerror:', e.message));
  await page.addInitScript(() => { localStorage.mode = 'touch'; });
  await page.goto(BASE + '/' + which + '/index.html');
  return { ctx, page };
}
const st = (page) => page.evaluate(() => ({
  i, label: document.getElementById('step').textContent, shower: showerOf(cur()), inSh: inShower(cur()), paused,
  doneDisabled: document.querySelector('[data-c="done"]').disabled,
  skip: (() => { const b = document.getElementById('skipShowerBtn'); return b ? getComputedStyle(b).display !== 'none' : null; })(),
  status: document.getElementById('status').textContent, timers: stepT.length,
}));
async function startTo(page, pred) {
  await page.click('#start');
  await page.waitForTimeout(500);
  for (let n = 0; n < 30; n++) {
    const s = await st(page);
    if (pred(s)) return s;
    await page.click('[data-c="done"]');
    await page.waitForTimeout(250);
  }
  throw new Error('never reached target step');
}

try {
  // Morning
  {
    const { ctx, page } = await open('morning');
    let s = await startTo(page, s => s.shower === 'enter');
    assert(s.inSh && !s.doneDisabled, 'Morning: on "Get into the shower", touch Done is enabled');
    assert(s.skip === true, 'Morning: Skip shower visible on the first timed shower step');
    assert(/Tap Done to move ahead, or Skip shower/.test(s.status), 'Morning: shower note wording: ' + s.status);
    assert(!/press Done/i.test(s.label), 'Morning: timed shower step label has no "press Done": ' + s.label);

    await page.evaluate(() => handle('i am done'));
    await page.waitForTimeout(200);
    let s2 = await st(page);
    assert(s2.i === s.i, 'Morning: voice "i am done" during timed shower step is ignored');

    await page.click('[data-c="done"]'); await page.waitForTimeout(250);
    s2 = await st(page);
    assert(s2.i === s.i + 1 && /soap/i.test(s2.label), 'Morning: touch Done advances to next shower step: ' + s2.label);
    await page.click('[data-c="done"]'); await page.waitForTimeout(250);
    s2 = await st(page);
    assert(s2.i === s.i + 2 && /rinse/i.test(s2.label), 'Morning: touch Done advances again: ' + s2.label);

    await page.evaluate(() => handle("back")); await page.waitForTimeout(250);
    const sb = await st(page);
    assert(sb.i === s.i + 1 && /soap/i.test(sb.label), 'Morning: Back steps back one shower step: ' + sb.label);
    await page.waitForTimeout(100);
    const sb2 = await st(page);
    assert(sb2.i === sb.i, 'Morning: Back leaves no old timer that jumps ahead');
    await page.click('[data-c="done"]'); await page.waitForTimeout(250);

    // Pause safety
    await page.click('[data-c="pause"]'); await page.waitForTimeout(200);
    await page.click('#skipShowerBtn'); await page.waitForTimeout(200);
    await page.click('[data-c="done"]'); await page.waitForTimeout(200);
    s2 = await st(page);
    assert(s2.paused && s2.i === s.i + 2, 'Morning: while paused, Skip shower and Done do not move the step');
    await page.click('#resumeBtn'); await page.waitForTimeout(300);
    s2 = await st(page);
    assert(!s2.paused && s2.i === s.i + 2 && s2.inSh, 'Morning: resumed on the same shower step');

    await page.click('#skipShowerBtn'); await page.waitForTimeout(300);
    s2 = await st(page);
    assert(s2.shower === 'exit' && /step out/i.test(s2.label), 'Morning: Skip shower jumps to the exit step: ' + s2.label);
    assert(s2.skip === false, 'Morning: Skip shower hidden on the exit step');
    assert(!s2.doneDisabled, 'Morning: Done enabled on the exit step');
    const exitI = s2.i;
    await page.waitForTimeout(1500);
    s2 = await st(page);
    assert(s2.i === exitI, 'Morning: stays on exit step (old shower timers cancelled)');
    await page.click('[data-c="done"]'); await page.waitForTimeout(300);
    s2 = await st(page);
    assert(s2.i === exitI + 1 && !s2.inSh && s2.skip === false, 'Morning: Done on exit continues to "' + s2.label + '"');
    await ctx.close();
  }
  // Bedtime unaffected (no skip button, Done works)
  {
    const { ctx, page } = await open('bedtime');
    await page.click('#start'); await page.waitForTimeout(500);
    let s = await st(page);
    assert(s.skip === null, 'Bedtime: no Skip shower button (guarded when absent)');
    const i0 = s.i;
    await page.click('[data-c="done"]'); await page.waitForTimeout(300);
    s = await st(page);
    assert(s.i === i0 + 1 && !s.doneDisabled, 'Bedtime: Done still advances normally');
    await page.click('[data-c="pause"]'); await page.waitForTimeout(200);
    s = await st(page);
    assert(s.paused, 'Bedtime: Pause still works');
    await page.click('#resumeBtn'); await page.waitForTimeout(200);
    s = await st(page);
    assert(!s.paused, 'Bedtime: Resume still works');
    await ctx.close();
  }
} catch (e) { failed++; console.error('  ERROR', e); }
await browser.close(); srv.close();
console.log('\n=== voice-steps shower controls: ' + passed + ' passed, ' + failed + ' failed ===');
process.exit(failed ? 1 : 0);
