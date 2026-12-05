/* ==========================================================================
   v2.39 — MULTIPLY EVERY MONEY AMOUNT (e.g. ×10, ÷100)
   Every stored amount is multiplied; rates (%), counts, days and dates are not,
   so every figure the app works out (balances, statements, udhaar, the plan,
   interest, EMI splits) comes out multiplied by the same number.
   Not touched: locked notes (PNote), documents, text you typed.
   A Drive backup is made first when Drive is set up, and Undo puts every
   record back exactly as it was.
   ======================================================================== */
const SCALE_CHOICES = [[10, '×10'], [100, '×100'], [1000, '×1000'], [0.1, '÷10'], [0.01, '÷100'], [0.001, '÷1000'], [0.0001, '÷10000']];
const r6 = n => Math.round(n * 1e6) / 1e6;
/* one record → its multiplied copy, or null when nothing in it changes */
function scaleRecord(r, f) {
  const x = JSON.parse(JSON.stringify(r)); let n = 0;
  const num = (o, k) => { if (o && o[k] != null && o[k] !== '' && isFinite(+o[k]) && +o[k] !== 0) { const was = o[k]; o[k] = typeof was === 'string' ? String(r6(+was * f)) : r6(+was * f); n++; } };
  if (x.type === 'fin') { num(x, 'amount'); num(x, 'paidAmount'); (x.pays || []).forEach(p => num(p, 'amt')); }
  else if (x.type === 'acct') { num(x, 'open'); num(x, 'amount'); num(x, 'emi'); if (x.sip) num(x.sip, 'amt'); (x.values || []).forEach(v => num(v, 'a')); if (x.int) num(x.int, 'amt'); if (x.billPlan) num(x.billPlan, 'amt'); }
  else if (x.type === 'recur') { num(x, 'amt'); (x.steps || []).forEach(s => num(s, 'a')); }
  else if (x.type === 'planmonth') { Object.values(x.items || {}).forEach(o => num(o, 'a')); (x.extra || []).forEach(o => num(o, 'a')); Object.keys(x.checked || {}).forEach(k => num(x.checked, k)); }
  else if (x.type === 'goal') num(x, 'amt');
  else if (x.type === 'budget') num(x, 'amount');
  else if (x.type === 'plancfg') num(x, 'openingCash');
  return n ? x : null;
}
const SCALE_TYPES = ['fin', 'acct', 'recur', 'planmonth', 'goal', 'budget', 'plancfg'];
function scalePlan(f) { return Object.values(records).filter(r => !r.deleted && SCALE_TYPES.includes(r.type)).map(r => ({ was: r, now: scaleRecord(r, f) })).filter(x => x.now); }
function applyScale(plan) {
  plan.forEach(({ now }) => { const r = records[now.id]; if (!r) return; Object.keys(r).forEach(k => { if (!(k in now)) delete r[k]; }); Object.assign(r, now); put(r, { render: false }); });
}
function scaleSheet() {
  if (!finUnlocked()) { toast('Enter your private code first.'); return; }
  const c = planCfg(), worth = c ? balancesOn(c, todayISO()).money : null;
  const nonzero = all('fin').map(e => +e.amount || 0).filter(v => v > 0), smallest = nonzero.length ? Math.min(...nonzero) : 0;
  const cnt = t => all(t).length;
  planSheet('Multiply all amounts', `<p class="hint" style="margin:0 4px 10px">Every amount in Money is multiplied by the number you pick: Ledger entries and udhaar (with every payment), opening balances, loans, EMIs, SIPs, fund values, recurring items, check-ups, goals and budgets. <b>Not changed:</b> interest and return rates (%), dates, days, number of EMIs, locked notes, documents and anything you typed as text.</p>
    <div class="field"><label>Multiply by</label><div class="wrapchips" id="scF">${SCALE_CHOICES.map(([v, l], i) => `<button type="button" data-f="${v}" class="${i === 0 ? 'on' : ''}">${l}</button>`).join('')}<button type="button" data-f="other">Other</button></div>
      <input id="scOther" class="hidden" inputmode="decimal" placeholder="e.g. 2.5 or 0.5" style="margin-top:8px"></div>
    <div class="group pl-group" id="scPrev"></div>
    <label class="switch-row" style="margin-top:10px"><span>I understand every amount changes, on all my devices<small>${driveOn() ? 'A backup is saved to your Drive folder first, and Undo is offered straight after.' : 'Drive is not set up, so no backup is made first — save one from Settings → Data if you want one. Undo is offered straight after.'}</small></span><input type="checkbox" class="sw" id="scOk"></label>`,
    () => {
      const f = scaleFactor();
      if (!(f > 0) || f === 1) { planMsg('Pick a number other than 1.', true); return false; }
      if (!$('scOk').checked) { planMsg('Tick “I understand…” to go ahead.', true); return false; }
      runScale(f); return true;
    }, 'Multiply');
  const scaleFactor = () => { const on = $('scF').querySelector('.on'); if (!on) return NaN; return on.dataset.f === 'other' ? calcAmount($('scOther').value) : +on.dataset.f; };
  const prev = () => {
    const f = scaleFactor(), ok = f > 0 && f !== 1, plan = ok ? scalePlan(f) : [];
    const li = (k, v, sub) => `<div class="pl-row"><span class="r-name">${k}${sub ? `<small class="dq-sub">${sub}</small>` : ''}</span><b class="mono">${v}</b></div>`;
    $('scPrev').innerHTML = !ok ? li('Pick a number', '—') :
      (worth != null ? li('Money you have', `${rsShort(worth)} → ${rsShort(worth * f)}`) : '')
      + (smallest ? li('Smallest Ledger amount', `${rs(smallest)} → ${rs(r6(smallest * f))}`, r6(smallest * f) < 0.01 ? 'shows as ₹0.00 — kept to 6 decimals, so multiplying back restores it' : '') : '')
      + li('Records changed', String(plan.length), `${cnt('fin')} Ledger entries · ${cnt('acct')} accounts · ${cnt('recur')} recurring · ${cnt('planmonth')} check-up months`);
    $('pshSave').textContent = ok ? 'Multiply by ' + (f >= 1 ? f : '1/' + r6(1 / f)) : 'Multiply';
  };
  $$('#scF button').forEach(b => b.addEventListener('click', () => { $$('#scF button').forEach(x => x.classList.toggle('on', x === b)); $('scOther').classList.toggle('hidden', b.dataset.f !== 'other'); if (b.dataset.f === 'other') $('scOther').focus(); prev(); }));
  $('scOther').addEventListener('input', prev);
  prev();
}
async function runScale(f) {
  const plan = scalePlan(f);
  if (!plan.length) { toast('There are no amounts to change.'); return; }
  if (driveOn()) {
    toast('Saving a backup to Drive first…', null, null, 30000);
    try { await AutoBackup.run(); } catch (e) { RLOG.error('scale backup', e); toast('Could not save the backup (' + e.message + '). Nothing was changed.'); return; }
  }
  const before = plan.map(x => JSON.parse(JSON.stringify(x.was)));
  applyScale(plan); scheduleRender();
  RLOG.info('scaled money amounts', f, plan.length);
  toast(`Every amount multiplied by ${f >= 1 ? f : '1/' + r6(1 / f)} (${plan.length} records).`, 'Undo', () => {
    before.forEach(b => { const r = records[b.id]; if (!r) return; Object.keys(r).forEach(k => { if (!(k in b)) delete r[k]; }); Object.assign(r, b); put(r, { render: false }); });
    scheduleRender(); toast('Amounts put back as they were.');
  }, 30000);
}
