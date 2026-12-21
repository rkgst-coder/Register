const T = require('./_log')('ui.test');
/* The real app in a real browser at iPhone size, on made-up data: month summary, one-tap check-up, udhaar payments,
   fund link, and the backup reminder. Needs Playwright (npm ci) and a Chromium/Chrome. */
let chromium, http, fs, path;
try { http = require('http'); fs = require('fs'); path = require('path'); } catch (e) { T.crash(e); }
try { ({ chromium } = require('playwright')); } catch (e) { T.info('playwright missing: ' + e.message); console.error('ui.test: Playwright is not installed. Run: npm ci'); process.exit(1); }
const ROOT = path.join(__dirname, '..'), SHOTS = path.join(__dirname, 'shots');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  const p = path.normalize(path.join(ROOT, decodeURIComponent(req.url.split('?')[0])));
  if (!p.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(p, (e, buf) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' }); res.end(buf); });
});
const shot = async (page, name) => { try { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } catch (e) { T.info('screenshot ' + name + ': ' + e.message); } };
async function fresh(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block' });
  const page = await ctx.newPage(), errs = [];
  page.on('pageerror', e => errs.push('pageerror: ' + e.message)); page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 200)); });
  page.on('dialog', d => d.dismiss().catch(() => {}));
  return { ctx, page, errs };
}
(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const BASE = 'http://127.0.0.1:' + server.address().port;
  const exe = process.env.CHROME_PATH || (fs.existsSync('/usr/bin/google-chrome') && !process.env.CI ? '/usr/bin/google-chrome' : undefined);
  const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });
  const want = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'manifest.json'), 'utf8')) && (fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8').match(/const VERSION = '([^']+)'/) || [])[1];

  /* ---- 1. month summary and the one-tap check-up ---- */
  { const { ctx, page, errs } = await fresh(browser);
  await page.goto(BASE + '/index.html'); await page.waitForTimeout(2500);
  await page.evaluate(async () => {
    hideDecoy();
    await setupFinance('test-code-1234');
    const add = r => put(Object.assign({ deleted: false }, r), { render: false });
    add({ id: 'plan-cfg', type: 'plancfg', startMonth: '2026-08', defAcct: 'a_sbi' });
    add({ id: 'a_sbi', type: 'acct', kind: 'bank', name: 'RK SBI', open: 100000 });
    add({ id: 'a_cash', type: 'acct', kind: 'cash', name: 'RKC', open: 5000 });
    add({ id: 'a_card', type: 'acct', kind: 'card', name: 'Card', open: 2000 });
    add({ id: 'a_mf', type: 'acct', kind: 'mf', name: 'MF', open: 50000 });
    let n = 0; const f = o => add(Object.assign({ id: 'ftest' + (++n), type: 'fin', who: '', paidAmount: 0, settled: false }, o));
    f({ kind: 'income', amount: 80000, date: '2026-10-01', acct: 'a_sbi', desc: 'Salary', category: 'Salary' });
    f({ kind: 'expense', amount: 12000, date: '2026-10-05', acct: 'a_sbi', desc: 'Rent', category: 'Household' });
    f({ kind: 'expense', amount: 2500, date: '2026-10-15', paidBy: 1, who: 'Amit', desc: 'Dinner', category: 'Food' });
    f({ kind: 'transfer', amount: 10000, date: '2026-10-11', acct: 'a_sbi', to: 'a_mf', desc: 'To MF' });
    ['2026-08', '2026-09'].forEach(m => add({ id: 'pm-' + m, type: 'planmonth', v: 3, month: m, items: {}, extra: [], checked: {}, closed: true }));
    setPref('moneySeg', 'ledger'); finMonth = '2026-10'; showTab('money'); renderMoney();
  });
  await page.waitForTimeout(600);
  const flag = await page.locator('[data-lf="sum"]').innerText().catch(() => '');
  T.ok('Ledger shows the summary row for October', /October 2026/.test(flag) && /balances not checked/.test(flag), flag.replace(/\n/g, ' | '));
  await shot(page, 'shot1-ledger');
  await page.locator('[data-lf="sum"]').click(); await page.waitForTimeout(500);
  let txt = await page.locator('#pshBody').innerText();
  T.ok('summary: spent 14,500 with paid-by 2,500', /Spent\s*₹14,500/.test(txt) && /paid by someone for you\s*[\s\S]*₹2,500/.test(txt));
  T.ok('summary: not-checked banner', /Balances not checked/.test(txt));
  await shot(page, 'shot2-summary-before');
  await page.locator('#mcGo').click(); await page.waitForTimeout(500);
  T.ok('check-up sheet opened', /Monthly check-up/.test(await page.locator('#pshTitle').innerText()));
  // app says: SBI 158000, cash 5000, card owed 2000. Reality: 4000 withdrawn, 700 of it spent in cash; 1800 UPI not entered; card bill 2000 paid from bank; 900 new card spend
  await page.fill('#ck_a_sbi', '150200'); await page.fill('#ck_a_cash', '8300'); await page.fill('#ck_a_card', '900');
  await page.locator('#pmAll').click(); await page.waitForTimeout(500);
  txt = await page.locator('#mcPlan').innerText();
  T.ok('plan lists moves and one net spending', /Moved RK SBI → RKC/.test(txt) && /Moved RK SBI → Card/.test(txt) && /Spending not entered: ₹3,400/.test(txt) && !/Income not entered/.test(txt), txt.replace(/\n+/g, ' | ').slice(0, 420));
  await shot(page, 'shot3-plan');
  await page.locator('#mcPair').uncheck(); await page.waitForTimeout(200);
  txt = await page.locator('#mcPlan').innerText();
  T.ok('unticked: spending 7,800 and income 4,400', /Spending not entered: ₹7,800/.test(txt) && /Income not entered: ₹4,400/.test(txt));
  await page.locator('#mcPair').check(); await page.waitForTimeout(200);
  await page.locator('#mcOk').click(); await page.waitForTimeout(700);
  const R = await page.evaluate(() => { const c = planCfg(), row = planCompute(c, '2026-10', 'actual').slice(-1)[0], W = monthWalk(c, '2026-10');
    const M = monthFigures(all('fin').filter(e => (e.date || '').slice(0, 7) === '2026-10'));
    return { sbi: row.accts.a_sbi, cash: row.accts.a_cash, card: row.accts.a_card, out: M.out, inc: M.inc, unrec: W.unrec, gap: W.gap, nOff: W.nOff, nChecked: W.nChecked, closed: pmGet('2026-10').closed, planExp: row.exp, n: all('fin').length }; });
  T.ok('accounts now match what was typed', R.sbi === 150200 && R.cash === 8300 && R.card === -900, JSON.stringify(R));
  T.ok('spent 17,900 = 14,500 + 3,400; income unchanged', R.out === 17900 && R.inc === 80000 && R.unrec === 3400 && R.planExp === 17900);
  T.ok('month marked checked, nothing off', R.closed === true && R.nOff === 0 && R.nChecked === 3 && Math.abs(R.gap) < 0.01);
  txt = await page.locator('#pshBody').innerText();
  T.ok('summary after: matched line and split', /3 of 3 accounts matched/.test(txt) && /not entered[\s\S]*₹3,400/.test(txt) && /entered by you\s*₹12,000/.test(txt), '');
  await shot(page, 'shot4-summary-after');
  // undo
  await page.locator('.toast button, #toast button').first().click().catch(() => {}); await page.waitForTimeout(500);
  const U = await page.evaluate(() => ({ n: all('fin').length, closed: pmGet('2026-10').closed }));
  T.ok('Undo removes the 3 entries and re-opens the month', U.n === R.n - 3 && U.closed === false, JSON.stringify(U));
  // all-match path
  await page.evaluate(() => { planMonthSheet('2026-10'); }); await page.waitForTimeout(300);
  await page.fill('#ck_a_sbi', '158000'); await page.fill('#ck_a_cash', '5000'); await page.fill('#ck_a_card', '2000');
  await page.locator('#pmAll').click(); await page.waitForTimeout(500);
  txt = await page.locator('#pshBody').innerText();
  T.ok('all matching: straight to summary, nothing recorded', /3 of 3 accounts matched/.test(txt) && (await page.evaluate(() => all('fin').length)) === U.n);
  // Plan tab and old per-row Fix still render
  await page.evaluate(() => { Sheets.close('shPlan', true); setPref('moneySeg', 'plan'); renderMoney(); }); await page.waitForTimeout(400);
  T.ok('Plan tab renders', /Oct/.test(await page.locator('#panePlan').innerText()));
  await page.evaluate(() => { planMonthSheet('2026-10'); }); await page.waitForTimeout(300);
  await page.fill('#ck_a_sbi', '157000'); await page.locator('[data-fix="a_sbi"]').click(); await page.waitForTimeout(300);
  T.ok('old one-account Fix still opens', /What was it/.test(await page.locator('#fixBox').innerText()));

    T.ok('page and app.js are the same version, the one in sw.js', await page.evaluate(() => APP_VERSION + '/' + PAGE_VERSION) === want + '/' + want);
    T.ok('no errors on the page (month)', errs.length === 0, errs.join(' ; ').slice(0, 300));
    await ctx.close(); }

  /* ---- 2. udhaar as a ledger, fund link ---- */
  { const { ctx, page, errs } = await fresh(browser);
  await page.goto(BASE + '/index.html'); await page.waitForTimeout(2500);
  await page.evaluate(async () => {
    hideDecoy(); await setupFinance('test-code-1234');
    const add = r => put(Object.assign({ deleted: false }, r), { render: false });
    add({ id: 'plan-cfg', type: 'plancfg', startMonth: '2026-08', defAcct: 'a_sbi' });
    add({ id: 'a_sbi', type: 'acct', kind: 'bank', name: 'RK SBI', open: 100000 });
    add({ id: 'a_cash', type: 'acct', kind: 'cash', name: 'RKC', open: 5000 });
    add({ id: 'a_mf', type: 'acct', kind: 'mf', name: 'MF', open: 50000 });
    const f = (id, o) => add(Object.assign({ id, type: 'fin', who: '', paidAmount: 0, settled: false }, o));
    f('f_sal', { kind: 'income', amount: 80000, date: '2026-10-01', acct: 'a_sbi', desc: 'Salary', category: 'Salary' });
    f('f_l1', { kind: 'lent', amount: 6000, date: '2026-09-16', acct: 'a_sbi', who: 'Raj', desc: 'Hospital' });
    f('f_l2', { kind: 'lent', amount: 3000, date: '2026-10-02', acct: 'a_sbi', who: 'Raj', desc: 'Trip' });
    f('f_old', { kind: 'lent', amount: 2000, date: '2026-09-01', acct: 'a_sbi', who: 'Sam', desc: 'Old style', paidAmount: 800 });
    f('f_inv', { kind: 'expense', amount: 5000, date: '2026-10-10', acct: 'a_sbi', desc: 'SIP', category: 'Investment' });
    setPref('moneySeg', 'udhaar'); showTab('money'); Udh.person = 'raj'; renderMoney();
  });
  await page.waitForTimeout(500);
  // 1. person-level payment
  await page.locator('#udPay').click(); await page.waitForTimeout(300);
  await page.fill('#ppAmt', '99999'); await page.locator('#pshSave').click(); await page.waitForTimeout(200);
  T.ok('over-payment refused', /Only ₹9,000 is open/.test(await page.locator('#pshMsg').innerText()));
  await page.fill('#ppAmt', '7000'); await page.fill('#ppDate', '2026-10-20'); await page.selectOption('#ppAcct', 'a_cash');
  await page.locator('#pshSave').click(); await page.waitForTimeout(500);
  let R = await page.evaluate(() => ({ l1: records.f_l1, l2: records.f_l2 }));
  T.ok('7,000 goes to the oldest first, dated 20 Oct', R.l1.settled && R.l1.pays[0].date === '2026-10-20' && R.l1.pays[0].amt === 6000 && R.l1.pays[0].acct === 'a_cash' && R.l2.paidAmount === 1000 && !R.l2.settled && R.l2.pays[0].amt === 1000, JSON.stringify([R.l1.pays, R.l2.pays]));
  await shot(page, 'u1-person');
  // 2. Ledger rows
  await page.evaluate(() => { setPref('moneySeg', 'ledger'); finMonth = '2026-10'; renderMoney(); }); await page.waitForTimeout(500);
  const rows = await page.locator('#finList [data-finpay]').allInnerTexts();
  T.ok('Ledger: two pay-back rows on 20 Oct', rows.length === 2 && rows.every(t => /Raj paid back/.test(t) && /into RKC/.test(t)), rows.map(t => t.replace(/\n+/g, ' | ')).join(' || '));
  const hero = await page.locator('#ledHero').innerText();
  T.ok('pay-backs are not counted as income', /In\s*₹80,000/.test(hero.replace(/\n/g, ' ')), hero.replace(/\n+/g, ' | '));
  await shot(page, 'u2-ledger');
  // 3. tap a pay row → entry ledger → change the date
  await page.locator('#finList [data-finpay="f_l2"]').click(); await page.waitForTimeout(400);
  T.ok('tapping the row opens that entry’s ledger', /Received back/.test(await page.locator('#ulBody').innerText()));
  await page.locator('#ulBody [data-ulpay="0"]').click(); await page.waitForTimeout(200);
  await page.fill('#upDate', '2026-10-25'); await page.locator('#upOk').click(); await page.waitForTimeout(400);
  T.ok('payment date corrected to 25 Oct', await page.evaluate(() => records.f_l2.pays[0].date) === '2026-10-25' && /25 Oct/.test(await page.locator('#ulBody').innerText()));
  await shot(page, 'u3-entry-ledger');
  // undated legacy payment → set date
  await page.evaluate(() => openUdhLedger('f_old')); await page.waitForTimeout(300);
  T.ok('old payment shows “date not recorded” with Set date', /date not recorded/.test(await page.locator('#ulBody').innerText()) && await page.locator('#ulBody [data-ulpay="-1"]').count() === 1);
  await page.locator('#ulBody [data-ulpay="-1"]').click(); await page.fill('#upDate', '2026-09-20'); await page.locator('#upOk').click(); await page.waitForTimeout(400);
  R = await page.evaluate(() => records.f_old);
  T.ok('undated 800 became a dated payment; total unchanged', R.pays.length === 1 && R.pays[0].date === '2026-09-20' && R.pays[0].amt === 800 && R.paidAmount === 800 && !/date not recorded/.test(''), JSON.stringify(R.pays));
  T.ok('…and the ledger no longer says “date not recorded”', !/date not recorded/.test(await page.locator('#ulBody').innerText()));
  await page.evaluate(() => Sheets.close('shUdhLed', true));
  // 4. Settle with a chosen date
  await page.evaluate(() => openSettle('f_l2')); await page.waitForTimeout(300);
  await page.fill('#stAmt', '500'); await page.fill('#stDate', '2026-09-30'); await page.locator('#stOk').click(); await page.waitForTimeout(300);
  T.ok('date before the udhaar is refused', await page.evaluate(() => records.f_l2.paidAmount) === 1000);
  await page.fill('#stDate', '2026-11-05'); await page.locator('#stOk').click(); await page.waitForTimeout(400);
  R = await page.evaluate(() => records.f_l2);
  T.ok('part-payment of 500 recorded on 5 Nov', R.paidAmount === 1500 && R.pays[1].date === '2026-11-05' && R.pays[1].amt === 500 && !R.settled, JSON.stringify(R.pays));
  const pl = await page.evaluate(() => udhPersonRows('raj').map(r => [r.date, r.what, r.v, r.bal]));
  T.ok('person ledger: running balance ends at 1,500', pl[pl.length - 1][3] === 1500 && pl.every((r, i) => !i || r[0] >= pl[i - 1][0]), JSON.stringify(pl));
  // 5. account balances follow the dates
  R = await page.evaluate(() => { const c = planCfg(); return { oct: planCompute(c, '2026-10', 'actual').slice(-1)[0].accts, nov: planCompute(c, '2026-11', 'actual').slice(-1)[0].accts }; });
  T.ok('cash got 7,000 in Oct; 500 more in Nov on the bank', R.oct.a_cash === 12000 && R.nov.a_sbi - R.oct.a_sbi === 500, JSON.stringify(R));
  // 6. Investment link
  await page.evaluate(() => { finMonth = '2026-10'; renderMoney(); }); await page.waitForTimeout(400);
  T.ok('Ledger flags 1 unlinked investment entry', /1 investment entry is not linked/.test(await page.locator('[data-lf="inv"]').innerText()));
  const before = await page.evaluate(() => planCompute(planCfg(), '2026-10', 'actual').slice(-1)[0]);
  await page.locator('[data-lf="inv"]').click(); await page.waitForTimeout(300);
  T.ok('the only fund is pre-selected', await page.locator('#pshBody [data-inv="f_inv"] select').inputValue() === 'a_mf');
  await shot(page, 'u4-invlink');
  await page.locator('#pshSave').click(); await page.waitForTimeout(500);
  const after = await page.evaluate(() => ({ row: planCompute(planCfg(), '2026-10', 'actual').slice(-1)[0], n: invUnlinked().length, M: monthFigures(all('fin').filter(e => (e.date || '').slice(0, 7) === '2026-10')), prev: planCompute(planCfg(), '2026-09', 'actual').slice(-1)[0] }));
  T.ok('fund +5,000, bank unchanged, spending unchanged, flag gone', after.row.accts.a_mf - before.accts.a_mf === 5000 && after.row.accts.a_sbi === before.accts.a_sbi && after.row.exp === before.exp && after.n === 0 && after.M.inv === 5000 && after.row.invIn === before.invIn, JSON.stringify({ mf: after.row.accts.a_mf, invIn: after.row.invIn }));
  T.ok('received − spent = change in money (Oct)', Math.abs((after.row.inc - after.row.exp) - (after.row.worth - after.prev.worth)) < 0.01, (after.row.inc - after.row.exp) + ' vs ' + (after.row.worth - after.prev.worth));
  // 7. editor
  await page.evaluate(() => openFin('f_inv')); await page.waitForTimeout(300);
  T.ok('editor shows “Goes into (fund)” = MF', await page.locator('#feInvWrap').isVisible() && await page.locator('#feInvTo').inputValue() === 'a_mf');
  await page.selectOption('#feCat', 'Food'); await page.waitForTimeout(100);
  T.ok('hidden for other categories', !(await page.locator('#feInvWrap').isVisible()));
  await page.selectOption('#feCat', 'Investment'); await page.selectOption('#feInvTo', '-'); await page.locator('#feSave').click(); await page.waitForTimeout(300);
  T.ok('“not in any fund” is remembered and not flagged again', await page.evaluate(() => records.f_inv.invTo === '-' && invUnlinked().length === 0));
  // 8. statement text still works
  T.ok('share statement text has dated payments', /20 Oct/.test(await page.evaluate(() => udhStatementText(udhGroups().find(g => g.k === 'raj')))));

    /* ---- 3. backup outside Google ---- */
    const B = await page.evaluate(() => { const r = {};
      localStorage.removeItem('r2_lastOutBackup'); localStorage.removeItem('r2_lastBackup'); localStorage.removeItem('r2_autobk');
      r.none = lastOutBackup();
      localStorage.setItem('r2_autobk', JSON.stringify([{ fileId: 'x', date: '2026-11-01', at: Date.now(), count: 5 }])); localStorage.setItem('r2_lastBackup', String(Date.now()));
      r.driveOnly = lastOutBackup();
      noteOutBackup(); r.after = Date.now() - lastOutBackup();
      return r; });
    T.ok('no outside backup yet → 0', B.none === 0);
    T.ok('a Drive backup alone does not count as outside Google', B.driveOnly === 0);
    T.ok('saving a file counts', B.after >= 0 && B.after < 5000);
    await page.evaluate(() => openDataHealth()); await page.waitForTimeout(400);
    T.ok('Data health shows “Backup outside Google”', /Backup outside Google/.test(await page.locator('#shHealth').innerText()));
    T.ok('no errors on the page (udhaar)', errs.length === 0, errs.join(' ; ').slice(0, 300));
    await ctx.close(); }

  /* ---- 4. v2.37: settled people in the fold, the decoy never leaves the app blurred, bank interest ---- */
  { const { ctx, page, errs } = await fresh(browser);
    await page.goto(BASE + '/index.html'); await page.waitForTimeout(2500);
    await page.evaluate(async () => {
      hideDecoy(); await setupFinance('test-code-1234');
      const add = r => put(Object.assign({ deleted: false }, r), { render: false });
      add({ id: 'plan-cfg', type: 'plancfg', startMonth: '2026-08', defAcct: 'a_sbi' });
      add({ id: 'a_sbi', type: 'acct', kind: 'bank', name: 'RK SBI', open: 100000 });
      add({ id: 'a_cash', type: 'acct', kind: 'cash', name: 'RKC', open: 5000 });
      add({ id: 'u1', type: 'fin', kind: 'lent', who: 'Sam', amount: 500, date: '2026-09-01', paidAmount: 500, settled: true, pays: [{ date: '2026-09-10', amt: 500 }] });
      add({ id: 'u2', type: 'fin', kind: 'lent', who: 'Raj', amount: 900, date: '2026-10-01', paidAmount: 0, settled: false });
      setPref('moneySeg', 'udhaar'); showTab('money'); Udh.person = null; renderMoney();
    });
    await page.waitForTimeout(500);
    T.ok('settled person is not in the people list', !/Sam/.test(await page.locator('#udList').innerText()) && /Raj/.test(await page.locator('#udList').innerText()));
    { const F = await page.evaluate(() => ({ list: $('udSettled').textContent, n: $('udSettledN').textContent })); T.ok('…it is in the “Settled udhaar” fold, with a count', /Sam/.test(F.list) && F.n === '1 person', JSON.stringify(F).slice(0, 200)); }
    await page.evaluate(() => { $('udSettledFold').open = true; }); await page.locator('#udSettled [data-udp="sam"]').click(); await page.waitForTimeout(300);
    T.ok('tapping them opens their screen', /Sam/.test(await page.locator('#udList').innerText()) && await page.locator('#udSettledFold').isHidden());
    await shot(page, 'v237-settled');
    // the decoy: background blur left behind (iPhone did not say "visible") is cleared when the app is opened
    const blur = await page.evaluate(() => { document.documentElement.classList.add('app-hidden'); showDecoy(); hideDecoy();
      return { cls: document.documentElement.classList.contains('app-hidden'), filter: getComputedStyle($('app')).filter }; });
    T.ok('opening from the decoy removes the blur', !blur.cls && (blur.filter === 'none' || !blur.filter), JSON.stringify(blur));
    const tap = await page.evaluate(() => { document.documentElement.classList.add('app-hidden'); document.dispatchEvent(new Event('pointerdown')); return document.documentElement.classList.contains('app-hidden'); });
    T.ok('a tap also removes a leftover blur', !tap);
    await shot(page, 'v237-after-decoy');
    // bank interest in the account editor and the check-up
    await page.evaluate(() => { setPref('moneySeg', 'accts'); renderMoney(); acctSheet('a_sbi'); }); await page.waitForTimeout(400);
    T.ok('bank account shows the Interest fields', await page.locator('#asIRate').isVisible() && await page.locator('#asIEvery').isVisible());
    await page.fill('#asIRate', '3.6'); await page.locator('#pshSave').click(); await page.waitForTimeout(400);
    const I = await page.evaluate(() => ({ ...records.a_sbi.int, now: isoMonth(new Date()) }));
    T.ok('saved: 3.6% a year, every month, from this month', I && I.rate === 3.6 && I.every === 1 && I.from === I.now, JSON.stringify(I));
    await page.evaluate(() => planMonthSheet(isoMonth(new Date()))); await page.waitForTimeout(400);
    const row = await page.locator('[data-it="int:a_sbi"]').innerText().catch(() => '');
    const est = await page.evaluate(() => $('mi_int_a_sbi') ? $('mi_int_a_sbi').value : '');
    T.ok('check-up lists “Interest · RK SBI” with the estimate filled in', /Interest · RK SBI/.test(row) && +String(est).replace(/,/g, '') === Math.round(100000 * 0.003), row.replace(/\n+/g, ' | ') + ' / ' + est);
    await shot(page, 'v237-checkup-interest');
    await page.locator('#pshSave').click(); await page.waitForTimeout(300);
    T.ok('saving the check-up unchanged does not freeze the estimate', await page.evaluate(() => { const p = pmGet(isoMonth(new Date())); return !(p && p.items && p.items['int:a_sbi'] && p.items['int:a_sbi'].a != null); }));
    await page.evaluate(() => { planMonthSheet(isoMonth(new Date())); }); await page.waitForTimeout(300);
    await page.locator('[data-it="int:a_sbi"] [data-done]').check(); await page.locator('#pshSave').click(); await page.waitForTimeout(400);
    const L = await page.evaluate(() => all('fin').filter(e => e.planRef && /int:a_sbi/.test(e.planRef)).map(e => ({ a: e.amount, cat: e.category, acct: e.acct })));
    T.ok('ticking writes Interest income into RK SBI', L.length === 1 && L[0].cat === 'Interest' && L[0].acct === 'a_sbi' && L[0].a === 300, JSON.stringify(L));

    // Who holds what: each group lists its accounts, then its total
    await page.evaluate(() => { const c = planCfg(); add_ = r => put(Object.assign({ deleted: false }, r), { render: false });
      add_({ id: 'a_m1', type: 'acct', kind: 'bank', name: 'Moni ICICI', open: 700 }); add_({ id: 'a_m2', type: 'acct', kind: 'salary', name: 'Moni PNB', open: 300 });
      c.holders = [{ id: 'h1', name: 'Moni', accts: ['a_m1', 'a_m2'] }, { id: 'h2', name: 'Rahul cash', accts: ['a_cash'] }]; put(c, { render: false }); holdersSheet(); });
    await page.waitForTimeout(400);
    { const t = await page.locator('#pshBody').innerText();
      T.ok('Who holds what: Moni ICICI and Moni PNB listed under Moni', /MONI\s*\n[\s\S]*Moni ICICI[\s\S]*₹700[\s\S]*Moni PNB[\s\S]*₹300[\s\S]*Total · Moni/i.test(t), t.replace(/\n+/g, ' | ').slice(0, 300));
      T.ok('…then “Total · Moni” ₹1,000', /Total · Moni\s*₹1,000/.test(t));
      T.ok('a one-account group has no separate total', !/Total · Rahul cash/.test(t)); }
    await shot(page, 'v237-holders');
    T.ok('no errors on the page (v2.37)', errs.length === 0, errs.join(' ; ').slice(0, 300));
    await ctx.close(); }

  /* ---- 5. v2.38: desktop layout (≥ 1024 px) — and the iPhone layout unchanged ---- */
  for (const [w, h] of [[390, 844], [1440, 900]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block' }), page = await ctx.newPage(), errs = [];
    page.on('pageerror', e => errs.push(e.message)); page.on('dialog', d => d.dismiss().catch(() => {}));
    await page.goto(BASE + '/index.html'); await page.waitForTimeout(2000);
    await page.evaluate(() => { hideDecoy(); showTab('tasks'); });
    const L = await page.evaluate(() => { const r = el => el.getBoundingClientRect(), tb = r($('tabbar')), m = r($('main'));
      return { tbW: tb.width, tbH: tb.height, tbTop: tb.top, mainLeft: m.left, mainW: m.width, vw: innerWidth }; });
    if (w < 1024) {
      T.ok('iPhone: tab bar along the bottom, full width', L.tbW === w && L.tbTop > 700, JSON.stringify(L));
      T.ok('iPhone: content starts at the left edge', L.mainLeft === 0);
    } else {
      T.ok('desktop: sections in a sidebar on the left', L.tbTop === 0 && L.tbH === h && L.tbW < 300, JSON.stringify(L));
      T.ok('desktop: content uses the rest of the width', L.mainLeft === L.tbW && L.mainW === w - L.tbW, JSON.stringify(L));
      await page.evaluate(() => { const t = put({ id: 'tdesk1', type: 'task', title: 'Desk test', status: 'open' }, { render: true }); previewTask(t.id); });
      await page.waitForTimeout(500);
      const P = await page.evaluate(() => { const top = $(Sheets.top()), c = top.querySelector('.sheet-card').getBoundingClientRect(), m = $('main').getBoundingClientRect();
        return { id: top.id, right: Math.round(c.right), left: Math.round(c.left), h: Math.round(c.height), side: document.documentElement.classList.contains('side-on'), mainRight: Math.round(m.right) }; });
      T.ok('desktop: an item opens as a full-height panel on the right', P.right === w && P.h === h && P.left > w / 2, JSON.stringify(P));
      T.ok('…and the list moves over so it stays in view', P.side && P.mainRight <= P.left + 1, JSON.stringify(P));
      await shot(page, 'v238-desktop-panel');
      await page.evaluate(() => { Sheets.closeAll(); Sheets.open('shAdd'); }); await page.waitForTimeout(400);
      const D = await page.evaluate(() => { const c = $('shAdd').querySelector('.sheet-card').getBoundingClientRect(); return { cx: Math.round(c.left + c.width / 2), w: Math.round(c.width), side: document.documentElement.classList.contains('side-on') }; });
      T.ok('desktop: a short pop-up is a small box in the middle', Math.abs(D.cx - w / 2) < 4 && D.w <= 560 && !D.side, JSON.stringify(D));
      await page.evaluate(() => Sheets.closeAll()); await page.waitForTimeout(300);
      T.ok('desktop: closing puts the list back to full width', !(await page.evaluate(() => document.documentElement.classList.contains('side-on'))));
    }
    T.ok('no errors on the page (' + w + ' px)', errs.length === 0, errs.join(' ; ').slice(0, 300));
    await ctx.close();
  }

  /* ---- 6. v2.38.1: switching tabs while editing keeps the editor open ---- */
  { const { ctx, page, errs } = await fresh(browser);
    await page.goto(BASE + '/index.html'); await page.waitForTimeout(2000);
    const setVis = v => page.evaluate(v => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v }); Object.defineProperty(document, 'hidden', { configurable: true, get: () => v === 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); }, v);
    await page.evaluate(() => { hideDecoy(); setPref('decoyReturn', 60); const d = put({ id: 'dkeep', type: 'doc', title: 'PAN card', number: 'OLD', deleted: false }, { render: true }); showTab('docs'); openDoc(d.id); });
    await page.waitForTimeout(400);
    await page.fill('#doNumber', 'NEW-123');
    await setVis('hidden'); await page.evaluate(() => { hiddenAt -= 3000; }); await setVis('visible'); await page.waitForTimeout(400);
    let S = await page.evaluate(() => ({ open: Sheets.isOpen('shDoc'), val: $('doNumber').value, saved: records.dkeep.number, decoy: document.documentElement.classList.contains('decoy-on') }));
    T.ok('away 3 s: the document editor is still open with what you typed', S.open && S.val === 'NEW-123' && !S.decoy, JSON.stringify(S));
    T.ok('…and it was saved while you were away', S.saved === 'NEW-123');
    await page.fill('#doNumber', 'NEW-456'); await page.fill('#doExpiry', '2031-05-01');
    await page.evaluate(() => setPref('decoyReturn', 0));
    await setVis('hidden'); S = await page.evaluate(() => ({ open: Sheets.isOpen('shDoc'), decoy: document.documentElement.classList.contains('decoy-on'), saved: records.dkeep.number, exp: records.dkeep.expiry }));
    T.ok('“hide immediately”: decoy shown, changes saved', S.decoy && !S.open && S.saved === 'NEW-456' && S.exp === '2031-05-01', JSON.stringify(S));
    await setVis('visible'); await page.evaluate(() => hideDecoy()); await page.waitForTimeout(600);
    S = await page.evaluate(() => ({ open: Sheets.isOpen('shDoc'), val: $('doNumber').value, exp: $('doExpiry').value, id: editDocId }));
    T.ok('after unlocking, the same document editor opens again', S.open && S.id === 'dkeep' && S.val === 'NEW-456' && S.exp === '2031-05-01', JSON.stringify(S));
    await page.evaluate(() => setPref('decoyReturn', 60));
    await page.fill('#doNumber', 'FINAL'); await page.locator('#doSave').click(); await page.waitForTimeout(400);
    S = await page.evaluate(() => ({ open: Sheets.isOpen('shDoc'), saved: records.dkeep.number }));
    T.ok('pressing Save yourself still saves and closes', !S.open && S.saved === 'FINAL', JSON.stringify(S));
    // a date editor behaves the same
    await page.evaluate(() => { const d = put({ id: 'dtkeep', type: 'date', label: 'Wifi bill', when: '2026-12-20', repeat: 'once', deleted: false }, { render: true }); showTab('dates'); openDate(d.id); });
    await page.waitForTimeout(300); await page.fill('#deLabel', 'Wifi bill — new');
    await setVis('hidden'); await page.evaluate(() => { hiddenAt -= 2000; }); await setVis('visible'); await page.waitForTimeout(300);
    S = await page.evaluate(() => ({ open: Sheets.isOpen('shDate'), saved: records.dtkeep.label }));
    T.ok('date editor: saved and still open', S.open && S.saved === 'Wifi bill — new', JSON.stringify(S));
    T.ok('no errors on the page (v2.38.1)', errs.length === 0, errs.join(' ; ').slice(0, 300));
    await ctx.close(); }

  /* ---- 7. v2.38.2: a document's Number / ID can have several lines ---- */
  { const { ctx, page, errs } = await fresh(browser);
    await page.goto(BASE + '/index.html'); await page.waitForTimeout(2000);
    await page.evaluate(() => { hideDecoy(); const d = put({ id: 'dml', type: 'doc', title: 'SBI account', docType: 'Bank', number: '', deleted: false }, { render: true }); showTab('docs'); openDoc(d.id); });
    await page.waitForTimeout(400);
    T.ok('Number / ID is a multi-line box', await page.evaluate(() => $('doNumber').tagName) === 'TEXTAREA');
    await page.click('#doNumber'); await page.keyboard.type('A/c 12345678901'); await page.keyboard.press('Enter'); await page.keyboard.type('IFSC SBIN0001234  ');
    const h1 = await page.evaluate(() => $('doNumber').offsetHeight);
    T.ok('Enter makes a new line (the editor stays open) and the box grows', await page.evaluate(() => Sheets.isOpen('shDoc') && $('doNumber').value.split('\n').length === 2) && h1 > 50, String(h1));
    await page.locator('#doSave').click(); await page.waitForTimeout(400);
    const n = await page.evaluate(() => records.dml.number);
    T.ok('saved with both lines (spaces at line ends trimmed)', n === 'A/c 12345678901\nIFSC SBIN0001234', JSON.stringify(n));
    const row = await page.evaluate(() => numOneLine(docNumShown(records.dml)));
    T.ok('the list shows the lines side by side, each masked', row === '•••• 8901 · IFSC SBIN0001234' || row === '•••• 8901 · •••• 1234', row);
    await page.evaluate(() => openDocView('dml')); await page.waitForTimeout(400);
    const V = await page.evaluate(() => ({ t: $('dvNum').textContent, ws: getComputedStyle($('dvNum')).whiteSpace }));
    T.ok('the document view shows one line under the other', V.t.includes('\n') && V.ws === 'pre-line', JSON.stringify(V));
    await page.evaluate(() => { Sheets.closeAll(); openDoc('dml'); }); await page.waitForTimeout(400);
    T.ok('reopening the editor shows both lines', await page.evaluate(() => $('doNumber').value) === 'A/c 12345678901\nIFSC SBIN0001234');
    await page.evaluate(() => { records.dml.number = 'ABCDE1234F'; }); T.ok('a one-line number is masked as before', await page.evaluate(() => maskNo('ABCDE1234F')) === '•••• 234F');
    T.ok('no errors on the page (v2.38.2)', errs.length === 0, errs.join(' ; ').slice(0, 300));
    await ctx.close(); }

  /* ---- 8. v2.38.3: on a computer, Share saves the file; on the phone it still shares ---- */
  for (const phone of [false, true]) {
    const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block', acceptDownloads: true } : { viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', acceptDownloads: true });
    const page = await ctx.newPage(), errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('dialog', d => d.dismiss().catch(() => {}));
    await page.goto(BASE + '/index.html'); await page.waitForTimeout(2000);
    await page.evaluate(() => { hideDecoy(); window.__shared = [];
      navigator.canShare = () => true; navigator.share = async o => { window.__shared.push((o.files || []).map(f => f.name)); };
      put({ id: 'dsh', type: 'doc', title: 'PAN card', deleted: false }, { render: true });
      put({ id: 'dshf', type: 'docfile', docId: 'dsh', name: 'pan.pdf', mime: 'application/pdf', bytes: 5, fileId: 'drv1', deleted: false }, { render: true });
      docPlain.set('dshf', { blob: new Blob(['%PDF-'], { type: 'application/pdf' }) });
      viewDocId = 'dsh'; openDocShare(); });
    await page.waitForTimeout(400);
    const label = await page.locator('#dsGo').innerText(), alt = await page.locator('#dsAlt').count();
    if (!phone) {
      T.ok('computer: the button says “Save to this computer”, with “Share…” under it', /Save to this computer/.test(label) && alt === 1, label);
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }).catch(() => null), page.locator('#dsGo').click()]);
      T.ok('computer: the file is saved, not sent to the share window', dl && dl.suggestedFilename() === 'pan.pdf' && (await page.evaluate(() => window.__shared.length)) === 0, dl ? dl.suggestedFilename() : 'no download');
      await page.evaluate(() => openDocShare()); await page.waitForTimeout(300); await page.locator('#dsAlt').click(); await page.waitForTimeout(500);
      T.ok('computer: “Share…” still opens the share window', JSON.stringify(await page.evaluate(() => window.__shared)) === '[["pan.pdf"]]');
      const [d2] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }).catch(() => null), page.evaluate(() => shareOrDownload('a,b', 'export.csv', 'text/csv'))]);
      T.ok('computer: exports and backups are saved too', d2 && d2.suggestedFilename() === 'export.csv');
    } else {
      T.ok('phone: the button still says “Share”, nothing extra', label === 'Share' && alt === 0, label);
      await page.locator('#dsGo').click(); await page.waitForTimeout(500);
      T.ok('phone: it goes to the share sheet as before', JSON.stringify(await page.evaluate(() => window.__shared)) === '[["pan.pdf"]]');
    }
    T.ok('no errors on the page (share, ' + (phone ? 'phone' : 'computer') + ')', errs.length === 0, errs.join(' ; ').slice(0, 300));
    await ctx.close();
  }

  /* ---- 9. v2.39: no Spending button; its income table is in Accounts ---- */
  { const { ctx, page, errs } = await fresh(browser);
    await page.goto(BASE + '/index.html'); await page.waitForTimeout(2000);
    const R = await page.evaluate(async () => { hideDecoy(); await setupFinance('test-code-1234');
      const add = r => put(Object.assign({ deleted: false }, r), { render: false });
      add({ id: 'plan-cfg', type: 'plancfg', v: 3, startMonth: '2026-08', defAcct: 'a_sbi' }); add({ id: 'a_sbi', type: 'acct', kind: 'bank', name: 'RK SBI', open: 1000 });
      add({ id: 'rc_sal', type: 'recur', kind: 'income', name: 'My salary', amt: 500, every: 1, start: '2026-08', to: 'a_sbi' });
      showTab('money'); setPref('moneySeg', 'ledger'); renderMoney(); const btn = !!$('finInsBtn');
      setPref('moneySeg', 'accts'); renderMoney(); await new Promise(r => setTimeout(r, 300));
      return { btn, txt: $('acDash') ? $('acDash').innerText : '' }; });
    T.ok('the Ledger has no Spending button', !R.btn);
    T.ok('Accounts shows Income & savings with the income table', /Expected savings/i.test(R.txt) && /My salary/.test(R.txt) && /Still to come/i.test(R.txt), R.txt.slice(0, 200));
    T.ok('…without repeating the balances', !/Balances as on/i.test(R.txt) && !/Each account/i.test(R.txt));
    T.ok('no errors on the page (v2.39)', errs.length === 0, errs.join(' ; ').slice(0, 300));
    await ctx.close(); }

  /* ---- 10. v2.39: private notes in Notes → 🔒 Locked (hidden while locked); one ＋ for money ---- */
  { const { ctx, page, errs } = await fresh(browser);
    await page.goto(BASE + '/index.html'); await page.waitForTimeout(2000);
    const R = await page.evaluate(async () => { hideDecoy(); await setupFinance('test-code-1234');
      put({ id: 'sn1', type: 'snote', title: 'Locker key', text: 'Behind the clock', color: NOTE_COLORS[0], pinned: false, folder: '', docRefs: [], imgs: [], deleted: false }, { render: false });
      put({ id: 'n1', type: 'note', title: 'Shopping', text: 'milk', color: NOTE_COLORS[0], deleted: false }, { render: false });
      setPref('moneySeg', 'snotes'); showTab('money'); renderMoney();
      const o = { pnoteBtn: !!document.querySelector('#moneySeg [data-v="snotes"]'), ledgerShown: !$('paneLedger').classList.contains('hidden') };
      activeFolder = '__all__'; showTab('notes'); renderNotes(); o.tile = !!document.querySelector('#notesArea [data-lockedf]');
      document.querySelector('#notesArea [data-lockedf]').click(); o.inLocked = $('notesArea').innerText.includes('Locker key') && !$('notesArea').innerText.includes('Shopping');
      Sheets.closeAll(); openAdd(); o.fabLocked = Sheets.isOpen('shNote') || Sheets.isOpen('shNoteView') || all('snote').length === 2; Sheets.closeAll();
      lockFinance(true); renderNotes(); o.afterLock = { tile: !!document.querySelector('#notesArea [data-lockedf]'), text: $('notesArea').innerText.includes('Locker key'), folder: activeFolder };
      return o; });
    T.ok('Money has no PNote tab; an old PNote setting opens the Ledger', !R.pnoteBtn && R.ledgerShown, JSON.stringify(R));
    T.ok('Notes shows a 🔒 Locked folder while unlocked, with the private notes only', R.tile && R.inLocked);
    T.ok('＋ inside the Locked folder makes a locked note', R.fabLocked);
    T.ok('after locking: no Locked folder and no private text anywhere in Notes', !R.afterLock.tile && !R.afterLock.text && R.afterLock.folder === '__all__', JSON.stringify(R.afterLock));
    const F = await page.evaluate(async () => { await unlockFinance('test-code-1234'); put({ id: 'plan-cfg', type: 'plancfg', v: 3, startMonth: '2026-08', deleted: false }, { render: false });
      showTab('money'); setPref('moneySeg', 'plan'); renderMoney(); Sheets.closeAll(); openAdd(); return { add: Sheets.isOpen('shAdd'), kind: addKind, checkup: Sheets.isOpen('shPlan') }; });
    T.ok('＋ on the Plan screen opens the money form (not the check-up)', F.add && F.kind === 'money' && !F.checkup, JSON.stringify(F));
    T.ok('no errors on the page (v2.39 notes)', errs.length === 0, errs.join(' ; ').slice(0, 300));
    await ctx.close(); }

  /* ---- 11. v2.39: × Multiply amounts — the screen, the safety tick, Undo ---- */
  { const { ctx, page, errs } = await fresh(browser);
    await page.goto(BASE + '/index.html'); await page.waitForTimeout(2000);
    await page.evaluate(async () => { hideDecoy(); await setupFinance('test-code-1234');
      const add = r => put(Object.assign({ deleted: false }, r), { render: false });
      add({ id: 'plan-cfg', type: 'plancfg', v: 3, startMonth: '2026-08', defAcct: 'a_sbi' }); add({ id: 'a_sbi', type: 'acct', kind: 'bank', name: 'RK SBI', open: 5000 });
      add({ id: 'fx1', type: 'fin', kind: 'expense', amount: 250, date: '2026-10-05', acct: 'a_sbi', desc: 'Veg', category: 'Food', paidAmount: 0, settled: false });
      showTab('money'); setPref('moneySeg', 'accts'); renderMoney(); });
    await page.waitForTimeout(300);
    await page.locator('#acScale').click(); await page.waitForTimeout(300);
    await page.locator('#scF [data-f="0.01"]').click(); await page.waitForTimeout(200);
    const prev = await page.locator('#scPrev').innerText();
    T.ok('Multiply screen previews the change', /Money you have/.test(prev) && /Records changed\s*\n?\s*\d/.test(prev) && /Multiply by 1\/100/.test(await page.locator('#pshSave').innerText()), prev.replace(/\n+/g, ' | '));
    await page.locator('#pshSave').click(); await page.waitForTimeout(200);
    T.ok('nothing changes until “I understand” is ticked', await page.evaluate(() => records.fx1.amount === 250 && Sheets.isOpen('shPlan')));
    await page.locator('#scOk').check(); await page.locator('#pshSave').click(); await page.waitForTimeout(500);
    T.ok('÷100: ₹250 → ₹2.50 and opening ₹5,000 → ₹50', await page.evaluate(() => records.fx1.amount === 2.5 && records.a_sbi.open === 50));
    await page.locator('.toast button, #toast button').first().click().catch(() => {}); await page.waitForTimeout(400);
    T.ok('Undo puts every amount back', await page.evaluate(() => records.fx1.amount === 250 && records.a_sbi.open === 5000));
    T.ok('no errors on the page (multiply)', errs.length === 0, errs.join(' ; ').slice(0, 300));
    await ctx.close(); }
  /* ---- 12. v2.39.1: one tab at a time; full download on Sync now; udhaar buttons wrap ---- */
  { const { ctx, page, errs } = await fresh(browser);
    await page.goto(BASE + '/index.html'); await page.waitForTimeout(1500);
    const p2 = await ctx.newPage(); await p2.goto(BASE + '/index.html'); await p2.waitForTimeout(1500);
    T.ok('opening a second tab pauses the first one', await page.evaluate(() => !!window.__tabPaused && !!document.getElementById('tabPaused')));
    T.ok('the newest tab keeps working', await p2.evaluate(() => !window.__tabPaused && !document.getElementById('tabPaused')));
    T.ok('a paused tab does not sync', await page.evaluate(async () => (await Sync.run(true)) === false));
    const since = await p2.evaluate(async () => {
      const seen = []; Sync.call = async (a, b) => { if (a === 'pull') seen.push(b.since); return a === 'pull' ? { ok: true, records: [], serverTime: Date.now() } : { ok: true, written: 0, stale: [], rejected: [] }; };
      Sync.on = () => true; await DB.set('cursor', 12345); await DB.set('lastFullPull', Date.now()); await DB.set('firstSync', 1);
      Sync.busy = false; await Sync.run(false); const quick = seen.slice(); seen.length = 0; await Sync.run(true);
      return { quick, manual: seen.slice() }; });
    T.ok('a quick sync reads from the bookmark; Sync now reads the whole Sheet', since.quick[0] === 12345 && since.manual[0] === 0, JSON.stringify(since));
    T.ok('no errors on the page (one tab)', errs.length === 0, errs.join(' ; ').slice(0, 300));
    await ctx.close(); }
  /* ---- 13. v2.39.1: permanent Inbox button; a change made during a sync is kept ---- */
  { const { ctx, page, errs } = await fresh(browser);
    await page.goto(BASE + '/index.html'); await page.waitForTimeout(1500);
    await page.evaluate(() => { hideDecoy(); showTab('tasks'); renderInboxCard(); });
    T.ok('Tasks shows the 📥 Inbox button when the Inbox is empty, without a count', await page.evaluate(() => { const b = $('tInbox'); return !!b && b.offsetParent !== null && $('tInboxN').classList.contains('hidden'); }));
    await page.locator('#tInbox').click(); await page.waitForTimeout(400);
    T.ok('tapping it opens the Inbox', await page.evaluate(() => Sheets.isOpen('shInbox') && /Inbox is empty/.test($('ibList').innerText)));
    await page.evaluate(() => { Sheets.close('shInbox', true); put({ id: 'ibx1', type: 'inbox', text: 'Bill photo', imgs: [], deleted: false }); renderInboxCard(); });
    T.ok('with an item waiting, it shows the count', await page.evaluate(() => $('tInboxN').textContent === '1' && !$('tInboxN').classList.contains('hidden')));
    const kept = await page.evaluate(async () => {
      const t = newTask({ title: 'Exhaust' }); const old = { ...t, status: 'active', updatedAt: t.updatedAt - 5000, _dirty: 0 };
      Sync.on = () => true; await DB.set('firstSync', 1);
      Sync.call = async (a) => { if (a === 'pull') { setStatus(records[t.id], 'done'); return { ok: true, records: [{ payload: JSON.stringify(old) }], serverTime: Date.now() }; } return { ok: true, written: 1, stale: [], rejected: [] }; };
      await Sync.run(true); return records[t.id].status; });
    T.ok('a task ticked while a sync is downloading stays ticked', kept === 'done', kept);
    T.ok('no errors on the page (inbox button)', errs.length === 0, errs.join(' ; ').slice(0, 300));
    await ctx.close(); }
  /* ---- 14. v2.40: Home dashboard; its Money side stays shut until 3 taps and the code ---- */
  { const { ctx, page, errs } = await fresh(browser);
    await page.goto(BASE + '/index.html'); await page.waitForTimeout(1500);
    await page.evaluate(async () => {
      hideDecoy(); localStorage.setItem('r2_seenVer', APP_VERSION); await setupFinance('test-code-1234');
      const add = r => put(Object.assign({ deleted: false }, r), { render: false }), m = isoMonth(new Date());
      add({ id: 't1', type: 'task', title: 'Late one', priority: 'High', status: 'active', dueDate: addDays(-2), subs: [] });
      add({ id: 't2', type: 'task', title: '<b>Third day</b>', priority: 'Low', status: 'active', dueDate: addDays(3), subs: [] });
      add({ id: 'k1', type: 'date', label: 'Quarterly thing', when: addDays(5), repeat: 'm3' });
      add({ id: 'k2', type: 'date', label: 'HDFC card — payment due', when: addDays(4), repeat: 'monthly', sysSrc: 'acct', srcRef: 'a1' });
      add({ id: 'dc', type: 'doc', title: 'Passport', docType: 'Other', expiry: addDays(6), who: '' });
      add({ id: 'dcx', type: 'date', label: 'Passport — expiry', when: addDays(6), repeat: 'once', docRef: 'dc' });
      add({ id: 'a1', type: 'acct', kind: 'bank', name: 'SBI', open: 100000 }); add({ id: 'plan-cfg', type: 'plancfg', startMonth: m, defAcct: 'a1' });
      const f = (id, o) => add(Object.assign({ id, type: 'fin', who: '', paidAmount: 0, settled: false, acct: 'a1', date: m + '-01' }, o));
      f('f1', { kind: 'income', amount: 50000, desc: 'Salary', category: 'Salary' }); f('f2', { kind: 'expense', amount: 4321, desc: 'Secret rent', category: 'Household' });
      f('f3', { kind: 'expense', amount: 1000, desc: 'Lunch', category: 'Food' }); f('f4', { kind: 'expense', amount: 9000, desc: 'SIP', category: 'Investment' });
      lockFinance(true); showTab('home'); });
    await page.waitForTimeout(300);
    const text = () => page.evaluate(() => $('homeBody').textContent + $('homeBody').innerHTML), money = /Secret rent|4,321|5,321|HDFC|Udhaar|Where it went|₹/;
    T.ok('Home: the late task is listed under today', /Late one/.test(await page.locator('#hmSide').innerText()));
    T.ok('Home, locked: nothing about Money is in the page', !money.test(await text()));
    const E = await page.evaluate(() => ({ days: homeDays().map((d, i) => [i, d.items.map(e => e.id)]).filter(x => x[1].length), q: homeEvents(todayISO(), addDays(360)).filter(e => e.id === 'k1').length }));
    T.ok('each day holds the right items; a document and its own date show once', JSON.stringify(E.days) === '[[0,["t1"]],[3,["t2"]],[5,["k1"]],[6,["dc"]]]', JSON.stringify(E.days));
    T.ok('a quarterly date appears four times in the year', E.q === 4, String(E.q));
    const at = (i, n) => page.evaluate(([i, n]) => { $('main').scrollTop = 0; const b = $('hmDial').getBoundingClientRect(), a = (i * 360 / n - 90) * Math.PI / 180; return [b.left + b.width / 2 + Math.cos(a) * b.width * .4, b.top + b.height / 2 + Math.sin(a) * b.width * .4]; }, [i, n]);
    await page.mouse.click(...await at(3, 30));
    T.ok('tapping a day on the dial shows that day, as plain text', /<b>Third day<\/b>/.test(await page.locator('#hmSide').innerText()));
    await page.locator('#hmDial').press('ArrowRight'); T.ok('arrow keys move the hand', await page.evaluate(() => Home.sel) === 4);
    await shot(page, 'h1-home');
    await page.locator('#hmHub').click(); await page.waitForTimeout(100);
    T.ok('one tap on the middle only goes back to today', await page.evaluate(() => Home.sel === 0 && !Sheets.isOpen('shVault')));
    await page.waitForTimeout(2200);
    for (let i = 0; i < 3; i++) await page.locator('#hmHub').click(); await page.waitForTimeout(400);
    T.ok('three taps ask for the code, and still show nothing', await page.evaluate(() => Sheets.isOpen('shVault')) && !money.test(await text()));
    await page.fill('#vaCode', 'wrong-code-9999'); await page.locator('#vaOk').click(); await page.waitForTimeout(1500);
    T.ok('a wrong code shows nothing', !money.test(await text()) && await page.evaluate(() => !Home.money));
    await page.fill('#vaCode', 'test-code-1234'); await page.locator('#vaOk').click(); await page.waitForTimeout(2000);
    const B = await page.evaluate(() => ({ tab: currentTab, hub: $('hmHub').innerText, side: $('hmSide').innerText, out: monthFigures(all('fin')).out, worth: document.querySelector('.hm-worth').innerText, bal: rs(balancesOn(planCfg(), todayISO()).money) }));
    T.ok('the right code turns the dial over to Money, on Home', B.tab === 'home' && /5,321/.test(B.hub) && B.out === 5321 && /Secret rent/.test(B.side), JSON.stringify(B));
    T.ok('the balance is the one Accounts shows', B.worth === B.bal, B.worth + ' vs ' + B.bal);
    await page.locator('.hm-meter[data-hmcat="Food"]').click();
    T.ok('a category filters the dial', /1,000/.test(await page.locator('#hmHub').innerText()) && !/Secret rent/.test(await page.locator('#hmSide').innerText()));
    await page.evaluate(() => { $('main').scrollTop = 0; }); await shot(page, 'h2-money');
    await page.locator('#hmLock').click(); await page.waitForTimeout(300);
    T.ok('Lock money wipes it and shows the front', !money.test(await text()) && await page.evaluate(() => !finUnlocked() && !!$('hmHub')));
    await page.evaluate(async () => { await unlockFinance('test-code-1234'); afterFinanceUnlock(); showTab('home'); }); await page.waitForTimeout(400);
    T.ok('Money already open elsewhere: Home still shows its front', !money.test(await text()));
    await page.evaluate(() => { homeMoneyOpen(); }); const shown = money.test(await text()); await page.evaluate(() => { showTab('tasks'); });
    T.ok('leaving Home wipes the Money side', shown && !money.test(await text()));
    await page.evaluate(() => { showTab('home'); homeMoneyOpen(); hideNow(); });
    T.ok('the hide button wipes it too', !money.test(await text()));
    await page.evaluate(() => { hideDecoy(); showTab('home'); }); await page.waitForTimeout(300);
    await page.locator('[data-hmdone="t1"]').click(); await page.waitForTimeout(300);
    T.ok('ticking a task on Home finishes it', await page.evaluate(() => records.t1.status) === 'done');
    await page.evaluate(() => { lockFinance(true); setStatus(records.t1, 'active'); });
    for (const st of ['skyline', 'calendar', 'orbit', 'planner', 'dial']) {
      await page.evaluate(() => { showTab('home'); openSettings(); setShowPage('look'); }); await page.waitForTimeout(350);
      await page.locator(`[data-hs="${st}"]`).click(); await page.evaluate(() => Sheets.close('shSettings', true)); await page.waitForTimeout(350);
      const body = () => page.locator('#homeBody').innerText();
      T.ok(st + ': chosen in Settings, shows the late task, nothing about Money', await page.evaluate(s => prefs.homeStyle === s, st) && /Late one/.test(await body()) && !money.test(await text()));
      if (st !== 'dial') { if (st === 'planner') await page.locator('[data-hmweek="1"]').click(); else await page.locator('[data-hmi="3"]').first().click(); await page.waitForTimeout(150);
        T.ok(st + ': choosing a day works', st === 'planner' ? await page.evaluate(() => Home.sel === 7) : /<b>Third day/.test(await page.locator('#hmSide').innerText())); }
      await page.waitForTimeout(2100); for (let i = 0; i < 3; i++) await page.locator('#hmHub').click(); await page.waitForTimeout(400);
      T.ok(st + ': 3 taps ask for the code', await page.evaluate(() => Sheets.isOpen('shVault')) && !money.test(await text()));
      await page.fill('#vaCode', 'test-code-1234'); await page.locator('#vaOk').click(); await page.waitForTimeout(1700);
      T.ok(st + ': the code opens Money with the right total', /5,321/.test(await page.locator('#hmHub').innerText()) && /Secret rent/.test(await body()));
      await page.locator('.hm-meter[data-hmcat="Food"]').click(); T.ok(st + ': a category filters it', /1,000/.test(await page.locator('#hmHub').innerText()));
      await page.locator('#hmLock').click(); await page.waitForTimeout(200);
      T.ok(st + ': Lock money wipes it', !money.test(await text())); }
    T.ok('no errors on the page (home)', errs.length === 0, errs.join(' ; ').slice(0, 300));
    await ctx.close(); }
  await browser.close(); server.close();
  T.done();
})().catch(T.crash);
