/* ==========================================================================
   v2.40 — HOME: the dashboard
   Front: a dial of the next 30 days (tasks, key dates, documents running out), the chosen day's list,
          the year ahead, tasks and recent notes. Nothing on it comes from Money.
   Back:  the same dial for a month of spending. It opens only with 3 taps on the middle of the dial AND the
          private code (Face ID where set up). It closes, and its HTML is wiped, when Money locks or you leave Home.
   ======================================================================== */
const HOME_DAYS = 30, HOME_C = 200;                       // the dial is drawn in a 400 × 400 box
const Home = { sel: 0, ang: 0, month: null, money: false, ym: null, day: 0, cat: null, taps: 0, tapT: null };
const HOME_KIND = { task: ['Task', '#B8902F'], date: ['Key date', '#4E94D6'], doc: ['Document', '#D9655A'] };
const HOME_PRIVATE_SRC = new Set(['acct', 'recur', 'vault', 'snote']);   // dates made by Money or private notes stay off the front

/* ---------- what falls when ---------- */
/* every time a key date falls between two days, both included */
function homeOcc(d, from, to) {
  const base = new Date(d.when + 'T00:00:00'); if (isNaN(base)) return [];
  const step = REP_MONTHS[d.repeat], out = [];
  if (!step) return d.when >= from && d.when <= to ? [d.when] : [];
  const months = monthsBetween(d.when.slice(0, 7), from.slice(0, 7));
  for (let k = Math.max(0, Math.floor(months / step) - 1), i = 0; i < 40; k++, i++) {
    const iso = isoLocal(addMonthsKeep(base, step * k, base.getDate()));
    if (iso > to) break; if (iso >= from) out.push(iso);
  }
  return out;
}
function homeEvents(from, to) {
  const E = [], inR = iso => iso && iso >= from && iso <= to;
  all('date').forEach(d => {
    if (!d.when || HOME_PRIVATE_SRC.has(d.sysSrc)) return;
    const doc = d.docRef && records[d.docRef]; if (doc && !doc.deleted && doc.expiry === d.when) return;   // the document itself is listed
    homeOcc(d, from, to).forEach(iso => E.push({ k: 'date', id: d.id, iso, t: d.label, s: repWord(d.repeat) }));
  });
  all('doc').forEach(d => { if (inR(d.expiry)) E.push({ k: 'doc', id: d.id, iso: d.expiry, t: d.title, s: dueWord(d.dueKind || 'expiry') }); });
  return E;
}
function homeTasks(from, to) {
  const E = [], inR = iso => iso && iso >= from && iso <= to;
  all('task').filter(t => t.status !== 'done').forEach(t => {
    if (inR(t.dueDate)) E.push({ k: 'task', id: t.id, iso: t.dueDate, t: t.title, s: t.dueTime ? fmtTime12(t.dueTime) : '', p: t.priority, tm: t.dueTime || '99' });
    (t.subs || []).map(normSub).forEach((s, i) => { if (!s.done && inR(s.dueDate)) E.push({ k: 'task', id: t.id, step: i, iso: s.dueDate, t: s.text, s: 'step in ' + t.title, p: s.priority, tm: '99' }); });
  });
  const rank = e => PRIOS.indexOf(e.p);
  return E.sort((a, b) => a.iso.localeCompare(b.iso) || a.tm.localeCompare(b.tm) || rank(a) - rank(b));
}
/* one list per dial day; what is already late sits on today */
function homeDays() {
  const t = todayISO(), to = addDays(HOME_DAYS - 1), days = Array.from({ length: HOME_DAYS }, (_, i) => ({ iso: addDays(i), items: [] }));
  [...homeTasks('0000-01-01', to), ...homeEvents(addDays(-10), to).filter(e => e.k === 'doc' || e.iso >= t)].forEach(e => {
    const n = Math.max(0, daysTo(e.iso)); if (days[n]) days[n].items.push({ ...e, late: e.iso < t });
  });
  return days;
}

/* ---------- drawing ---------- */
const homePt = (r, deg) => { const a = (deg - 90) * Math.PI / 180; return [HOME_C + r * Math.cos(a), HOME_C + r * Math.sin(a)]; };
const homeXY = (r, deg) => homePt(r, deg).map(v => v.toFixed(1));
function homeWedge(r0, r1, a0, a1) {
  const big = a1 - a0 > 180 ? 1 : 0;
  return `M${homeXY(r0, a0)}L${homeXY(r1, a0)}A${r1} ${r1} 0 ${big} 1 ${homeXY(r1, a1)}L${homeXY(r0, a1)}A${r0} ${r0} 0 ${big} 0 ${homeXY(r0, a0)}Z`;
}
/* three kinds, three shapes: never told apart by colour alone */
function homeMark(k, x, y, s) {
  const c = HOME_KIND[k][1]; x = +x; y = +y; s = s || 5.5;
  if (k === 'task') return `<circle cx="${x}" cy="${y}" r="${s}" fill="${c}"/>`;
  if (k === 'date') return `<path d="M${x} ${y - s * 1.3}L${x + s * 1.3} ${y}L${x} ${y + s * 1.3}L${x - s * 1.3} ${y}Z" fill="${c}"/>`;
  return `<rect x="${x - s * .95}" y="${y - s * .95}" width="${s * 1.9}" height="${s * 1.9}" rx="1.5" fill="${c}"/>`;
}
const homeKey = k => `<svg class="hm-key" viewBox="0 0 16 16" aria-hidden="true">${homeMark(k, 8, 8, 5)}</svg>`;
/* labels: one per day · ring(i, degrees): what is drawn for day i */
function homeDial(labels, ring, sel, name, cls) {
  const n = labels.length, w = 360 / n;
  let g = '';
  labels.forEach((l, i) => { const [x, y] = homeXY(179, i * w); g += `<text x="${x}" y="${(+y + 4.5).toFixed(1)}" class="hm-n${l.soft ? ' soft' : ''}${l.now ? ' now' : ''}">${l.n}</text>${ring(i, i * w)}`; });
  return `<div class="hm-dial ${cls || ''}" id="hmDial" data-n="${n}" tabindex="0" role="slider" aria-label="${name}" aria-valuemin="1" aria-valuemax="${n}" aria-valuenow="${sel + 1}">
    <svg viewBox="0 0 400 400" aria-hidden="true"><circle cx="200" cy="200" r="198" class="hm-disc"/>
      <path class="hm-hand" id="hmHand" d="${homeWedge(80, 194, -w / 2, w / 2)}" style="transform:rotate(${Home.ang}deg)"/>${g}</svg>
    <button class="hm-hub" id="hmHub" type="button"></button></div>`;
}
/* turn the hand the short way round */
function homeTurn(i, n) { const want = i * 360 / n; let d = (want - Home.ang) % 360; if (d > 180) d -= 360; if (d < -180) d += 360; Home.ang += d; }

/* ---------- front ---------- */
function homeFront() {
  const days = homeDays(); Home.days = days; if (Home.sel >= HOME_DAYS) Home.sel = 0;
  const style = HOME_STYLES[homeStyle()], pages = `<div class="hm-pages">${homeYear()}${homeWork()}${homeNotes()}</div>`;
  if (style.front) return style.front(days, homeLegend(days)) + pages;
  homeTurn(Home.sel, HOME_DAYS);
  const labels = days.map((d, i) => { const x = new Date(d.iso + 'T00:00:00'); return { n: x.getDate(), soft: x.getDay() === 0 || x.getDay() === 6, now: !i }; });
  const dial = homeDial(labels, (i, a) => {
    const L = days[i].items, show = L.length > 4 ? L.slice(0, 3) : L; let g = '';
    show.forEach((e, j) => { g += homeMark(e.k, ...homePt(154 - j * 17, a)); });
    if (L.length > 4) { const [x, y] = homeXY(103, a); g += `<text x="${x}" y="${(+y + 4).toFixed(1)}" class="hm-more">+${L.length - 3}</text>`; }
    return g;
  }, Home.sel, 'Next 30 days');
  return `<div class="hm-top"><div class="hm-l">${dial}${homeLegend(days)}</div><section class="hm-side" id="hmSide" aria-live="polite"></section></div>${pages}`;
}
function homeLegend(days) {
  const seen = days.flatMap(d => d.items);
  return `<div class="hm-legend">${Object.keys(HOME_KIND).map(k => { const n = seen.filter(e => e.k === k).length; return `<span>${homeKey(k)}${n} ${esc(HOME_KIND[k][0].toLowerCase())}${n === 1 ? '' : 's'}</span>`; }).join('')}</div>`;
}
function homeSide() {
  const d = Home.days[Home.sel], x = new Date(d.iso + 'T00:00:00'), late = d.items.filter(e => e.late).length;
  $('hmHub').innerHTML = `<small>${esc(dateFmt(x, { weekday: 'long' }))}</small><b>${x.getDate()}</b><small>${esc(dateFmt(x, { month: 'long' }))}</small>`;
  $('hmHub').setAttribute('aria-label', 'Back to today');
  if ($('hmDial')) $('hmDial').setAttribute('aria-valuetext', `${fmtDate(d.iso, true)}, ${d.items.length} item${d.items.length === 1 ? '' : 's'}`);
  if (!$('hmSide')) return;
  const next = Home.days.findIndex((z, i) => i > Home.sel && z.items.length);
  const row = e => `<div class="hm-row"><button class="hm-go" data-hm="${e.k}" data-id="${esc(e.id)}">${homeKey(e.k)}<span class="t">${esc(e.t)}${e.s ? `<small>${esc(e.s)}</small>` : ''}</span><span class="w${e.late ? ' neg' : ''}">${e.late ? (e.k === 'doc' ? 'expired ' : 'due ') + esc(fmtDate(e.iso)) : e.k === 'task' && e.p === 'High' ? 'High' : ''}</span></button>
    ${e.k === 'task' ? `<button class="hm-tick" data-hmdone="${esc(e.id)}"${e.step != null ? ` data-step="${e.step}"` : ''} aria-label="Mark done: ${esc(e.t)}"></button>` : ''}</div>`;
  $('hmSide').innerHTML = `<div class="hm-h"><h2>${Home.sel === 0 ? 'Today' : Home.sel === 1 ? 'Tomorrow' : esc(dateFmt(x, { weekday: 'long', day: 'numeric', month: 'long' }))}</h2>
      <button class="hm-nav" data-hmstep="-1" aria-label="Previous day"${Home.sel ? '' : ' disabled'}>‹</button><button class="hm-nav" data-hmstep="1" aria-label="Next day"${Home.sel < HOME_DAYS - 1 ? '' : ' disabled'}>›</button></div>
    ${late ? `<p class="hm-note neg">${late} already past ${late === 1 ? 'its' : 'their'} date</p>` : ''}
    ${d.items.length ? `<div class="hm-list">${d.items.map(row).join('')}</div>` : `<p class="hm-empty">Nothing due ${Home.sel === 0 ? 'today' : 'on this day'}.</p>`}
    ${next > 0 ? `<button class="linkbtn" data-hmday="${next}">Next: ${esc(Home.days[next].items[0].t.slice(0, 40))}, ${esc(relDay(Home.days[next].iso))}</button>` : ''}`;
}
function homeYear() {
  const cur = isoMonth(new Date()), E = homeEvents(todayISO(), monthEnd(monthAdd(cur, 11))), ms = Array.from({ length: 12 }, (_, i) => monthAdd(cur, i));
  if (!ms.includes(Home.month)) Home.month = (E.slice().sort((a, b) => a.iso.localeCompare(b.iso))[0] || { iso: cur }).iso.slice(0, 7);
  const cell = m => { const L = E.filter(e => e.iso.slice(0, 7) === m), n = k => L.filter(e => e.k === k).length, say = `${n('date')} key date${n('date') === 1 ? '' : 's'}, ${n('doc')} document${n('doc') === 1 ? '' : 's'}`;
    return `<button data-hmmonth="${m}" class="${m === Home.month ? 'on' : ''}" aria-pressed="${m === Home.month}" aria-label="${esc(monthLong(m))}: ${say}" data-tip="${say}"><b>${esc(monthShort(m).slice(0, 3))}</b><span>${n('date') ? homeKey('date') + n('date') : ''}${n('doc') ? homeKey('doc') + n('doc') : ''}</span></button>`; };
  const L = E.filter(e => e.iso.slice(0, 7) === Home.month).sort((a, b) => a.iso.localeCompare(b.iso));
  return `<section class="hm-page wide"><h2>The year ahead</h2><div class="hm-year">${ms.map(cell).join('')}</div>
    ${L.length ? `<div class="hm-list two">${L.slice(0, 14).map(e => `<div class="hm-row"><button class="hm-go" data-hm="${e.k}" data-id="${esc(e.id)}">${homeKey(e.k)}<span class="t">${esc(e.t)}</span><span class="w">${esc(fmtDate(e.iso))}</span></button></div>`).join('')}</div>${L.length > 14 ? `<p class="hm-note">and ${L.length - 14} more in Dates and Docs</p>` : ''}`
      : `<p class="hm-empty">No key dates or expiring documents in ${esc(monthLong(Home.month))}.</p>`}</section>`;
}
const homeBar = (v, max, col) => `<i class="hm-bar"><i style="width:${max > 0 ? Math.max(v > 0 ? 1.5 : 0, v / max * 100).toFixed(1) : 0}%${col ? ';background:' + col : ''}"></i></i>`;
function homeWork() {
  const T = all('task'), open = T.filter(t => t.status !== 'done'), max = Math.max(1, ...PRIOS.map(p => open.filter(t => t.priority === p).length));
  const by = {}; T.forEach(t => { if (t.status === 'done' && t.completedOn) by[t.completedOn] = (by[t.completedOn] || 0) + 1; });
  const D = Array.from({ length: 14 }, (_, i) => addDays(i - 13)), top = Math.max(1, ...D.map(d => by[d] || 0)), sum = D.reduce((s, d) => s + (by[d] || 0), 0);
  return `<section class="hm-page"><h2>Tasks</h2>
    ${PRIOS.map(p => { const n = open.filter(t => t.priority === p).length; return `<button class="hm-meter" data-hmtab="tasks"><span>${p}</span>${homeBar(n, max)}<b>${n}</b></button>`; }).join('')}
    <p class="hm-note">${sum} finished in the last 14 days</p>
    <div class="hm-cols" role="img" aria-label="${sum} tasks finished in the last 14 days">${D.map((d, i) => `<span data-tip="${by[d] || 0} finished, ${esc(fmtDate(d))}"><i style="height:calc((100% - 18px) * ${((by[d] || 0) / top).toFixed(3)})"></i><small>${i % 3 === 1 ? +d.slice(8) : ''}</small></span>`).join('')}</div></section>`;
}
function homeNotes() {
  const L = all('note').sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 4);
  const head = n => n.title || String(n.text || '').replace(/<[^>]*>/g, ' ').replace(/[#*_`>]/g, '').trim().split('\n')[0].slice(0, 80) || 'Untitled';
  return `<section class="hm-page"><h2>Recent notes</h2>${L.length ? `<div class="hm-notes">${L.map(n => `<button class="${ncls(n.color)}" data-hm="note" data-id="${esc(n.id)}"><b>${esc(head(n))}</b><small>${esc(timeAgo(n.updatedAt))}</small></button>`).join('')}</div>` : '<p class="hm-empty">No notes yet. Tap + to write one.</p>'}</section>`;
}

/* ---------- back: Money ---------- */
const homeSpend = e => e.kind === 'expense' && e.category !== 'Investment';   // the Ledger's meaning of “spent” (monthFigures)
const homeMoneyOk = () => Home.money && finUnlocked() && !window.GHOST;
function homeMoneyData() {
  const F = all('fin').filter(e => (e.date || '').slice(0, 7) === Home.ym), M = monthFigures(F), nDays = +monthEnd(Home.ym).slice(8), by = {};
  const S = F.filter(homeSpend); S.forEach(e => { const c = e.category || 'Other'; by[c] = (by[c] || 0) + (+e.amount || 0); });
  if (Home.cat && !by[Home.cat]) Home.cat = null;
  const shown = Home.cat ? S.filter(e => (e.category || 'Other') === Home.cat) : S, perDay = Array(nDays).fill(0);
  shown.forEach(e => { const i = +e.date.slice(8, 10) - 1; if (i in perDay) perDay[i] += +e.amount || 0; });
  return { F, M, nDays, cats: Object.entries(by).sort((a, b) => b[1] - a[1]), shown, perDay };
}
function homeBack() {
  const D = homeMoneyData(); Home.D = D; if (Home.day > D.nDays) Home.day = 0;
  const style = HOME_STYLES[homeStyle()];
  const t = todayISO(), max = Math.max(1, ...D.perDay), w = 360 / D.nDays;
  if (Home.day) homeTurn(Home.day - 1, D.nDays);
  const labels = D.perDay.map((v, i) => { const iso = Home.ym + '-' + String(i + 1).padStart(2, '0'), wd = new Date(iso + 'T00:00:00').getDay(); return { n: i + 1, soft: wd === 0 || wd === 6, now: iso === t }; });
  const dial = homeDial(labels, (i, a) => { const v = D.perDay[i]; return v > 0 ? `<path class="hm-spend" d="${homeWedge(86, 86 + Math.max(4, Math.sqrt(v / max) * 78), a - w * .36, a + w * .36)}"/>` : ''; }, Math.max(0, Home.day - 1), 'Spending by day', 'money' + (Home.day ? '' : ' all'));
  return `<div class="hm-bar-top"><button class="hm-nav" data-hmym="-1" aria-label="Previous month">‹</button><b>${esc(monthLong(Home.ym))}</b><button class="hm-nav" data-hmym="1" aria-label="Next month"${Home.ym < isoMonth(new Date()) ? '' : ' disabled'}>›</button><span></span><button class="btn small" id="hmLock">Lock money</button></div>
    ${style.back ? style.back(D) : `<div class="hm-top"><div class="hm-l">${dial}<p class="hm-note mid">A longer bar means more spent that day (square-root scale).</p></div><section class="hm-side" id="hmSide" aria-live="polite"></section></div>`}
    <div class="hm-pages">${homeCats(D)}${homeMonths()}${homeBalances()}${homeUdhaar()}</div>`;
}
function homeMoneySide() {
  const D = Home.D, sum = Home.day ? D.perDay[Home.day - 1] : D.shown.reduce((s, e) => s + (+e.amount || 0), 0), iso = Home.day ? Home.ym + '-' + String(Home.day).padStart(2, '0') : '';
  const L = Home.day ? D.F.filter(e => e.date === iso && (!Home.cat || (homeSpend(e) && (e.category || 'Other') === Home.cat))) : D.shown.slice().sort((a, b) => (+b.amount || 0) - (+a.amount || 0)).slice(0, 7);
  $('hmHub').innerHTML = `<small>${Home.cat ? esc(Home.cat) : 'Spent'}</small><b class="amt2">${rsShort(sum)}</b><small>${Home.day ? esc(fmtDate(iso)) : 'whole month'}</small>`;
  $('hmHub').setAttribute('aria-label', 'Show the whole month');
  if ($('hmDial')) $('hmDial').setAttribute('aria-valuetext', `${Home.day ? fmtDate(iso, true) : monthLong(Home.ym)}, spent ${rs(sum)}`);
  if ($('hmDial')) $('hmDial').classList.toggle('all', !Home.day);
  if (!$('hmSide')) return;
  const word = e => e.kind === 'income' ? 'received' : e.kind === 'transfer' ? 'transfer' : e.kind === 'lent' ? 'udhaar given' : e.kind === 'borrowed' ? 'udhaar taken' : e.category || 'Other';
  $('hmSide').innerHTML = `${homeThree(D)}
    <div class="hm-h"><h2>${Home.day ? esc(dateFmt(new Date(iso + 'T00:00:00'), { weekday: 'long', day: 'numeric', month: 'long' })) : Home.cat ? 'Largest in ' + esc(Home.cat) : 'Largest this month'}</h2></div>
    ${L.length ? `<div class="hm-list">${L.map(e => `<div class="hm-row"><button class="hm-go" data-hm="fin" data-id="${esc(e.id)}"><span class="t">${esc(e.desc || e.who || 'No description')}<small>${esc(word(e))}${Home.day ? '' : ', ' + esc(fmtDate(e.date))}</small></span><span class="amt ${e.kind === 'income' ? 'pos' : ''}">${e.kind === 'income' ? '+' : ''}${fmtMoney(e.amount)}</span></button></div>`).join('')}</div>`
      : `<p class="hm-empty">Nothing entered ${Home.day ? 'on this day' : 'for this month'}. Tap + to add an entry.</p>`}`;
}
const homeThree = D => `<div class="hm-three"><div><small>Received</small><b>${rs(D.M.inc)}</b></div><div><small>Spent</small><b>${rs(D.M.out)}</b></div><div><small>${D.M.net < 0 ? 'Overspent' : 'Left over'}</small><b class="${D.M.net < 0 ? 'neg' : 'pos'}">${rs(Math.abs(D.M.net))}</b></div></div>`;
function homeCats(D) {
  const max = D.cats.length ? D.cats[0][1] : 0;
  return `<section class="hm-page"><h2>Where it went</h2>${D.cats.length ? `${D.cats.map(([c, v]) => `<button class="hm-meter${Home.cat === c ? ' on' : ''}" data-hmcat="${esc(c)}" aria-pressed="${Home.cat === c}"><span>${esc(c)}</span>${homeBar(v, max)}<b>${rs(v)}</b></button>`).join('')}
    ${Home.cat ? '<button class="linkbtn" data-hmcat="">Show every category</button>' : '<p class="hm-note">Tap one to see only its spending.</p>'}` : '<p class="hm-empty">No spending in this month.</p>'}</section>`;
}
function homeMonths() {
  const cur = isoMonth(new Date()), ms = Array.from({ length: 6 }, (_, i) => monthAdd(cur, i - 5)), G = {};
  all('fin').forEach(e => { const m = (e.date || '').slice(0, 7); (G[m] = G[m] || []).push(e); });
  const R = ms.map(m => ({ m, ...monthFigures(G[m] || []) })), top = Math.max(1, ...R.flatMap(r => [r.inc, r.out]));
  return `<section class="hm-page"><h2>Last six months</h2><div class="hm-pairs">${R.map(r => { const say = `Received ${rs(r.inc)}, spent ${rs(r.out)}`;
    return `<button data-hmgo="${r.m}" class="${r.m === Home.ym ? 'on' : ''}" aria-label="${esc(monthLong(r.m))}. ${say}" data-tip="${say}"><span><i class="in" style="height:${(r.inc / top * 100).toFixed(1)}%"></i><i class="out" style="height:${(r.out / top * 100).toFixed(1)}%"></i></span><small>${esc(monthShort(r.m).slice(0, 3))}</small></button>`; }).join('')}</div>
    <div class="hm-legend left"><span><i class="sw2 in"></i>Received</span><span><i class="sw2 out"></i>Spent</span></div></section>`;
}
function homeBalances() {
  const c = planCfg(); let body;
  if (!c || !accts().length) body = '<p class="hm-empty">Add your accounts to see balances here.</p><button class="linkbtn" data-hmseg="accts">Set up accounts</button>';
  else {
    const B = balancesOn(c, todayISO()), line = (k, v, neg) => `<div class="hm-line"><span>${k}</span><b class="${neg ? 'neg' : ''}">${v}</b></div>`;
    body = `<div class="hm-worth ${B.money < 0 ? 'neg' : ''}">${rs(B.money)}</div>${line('Bank', rs(B.bank), B.bank < 0)}${line('Cash', rs(B.cash), B.cash < 0)}${line('Investments', rs(B.invest))}${line('Udhaar, net', rs(B.owed - B.owe), B.owed < B.owe)}${B.card ? line('Card dues', '−' + rs(B.card), true) : ''}${B.loan ? line('Loans (not taken out above)', rs(B.loan)) : ''}<button class="linkbtn" data-hmseg="accts">Open Accounts</button>`;
  }
  return `<section class="hm-page"><h2>Money you have today</h2>${body}</section>`;
}
function homeUdhaar() {
  const G = udhGroups().filter(g => g.open.length && Math.abs(g.bal) >= .5).sort((a, b) => Math.abs(b.bal) - Math.abs(a.bal)), L = G.slice(0, 6), max = L.length ? Math.abs(L[0].bal) : 1;
  return `<section class="hm-page"><h2>Udhaar</h2>${L.length ? `${L.map(g => `<button class="hm-meter" data-hmudh="${esc(g.k)}"><span>${esc(g.name)}<small>${g.bal > 0 ? 'owes you' : 'you owe'}</small></span>${homeBar(Math.abs(g.bal), max, g.bal > 0 ? 'var(--hm-in)' : 'var(--hm-out)')}<b>${rs(Math.abs(g.bal))}</b></button>`).join('')}${G.length > 6 ? `<button class="linkbtn" data-hmseg="udhaar">See all ${G.length} people</button>` : ''}` : '<p class="hm-empty">No open udhaar.</p>'}</section>`;
}

/* ---------- opening and closing the back ---------- */
function homeFlip() { const d = $('hmDial') || document.querySelector('#homeBody .hm-face'); if (d) d.classList.add('turn'); }
function homeMoneyOpen() {
  if (!finUnlocked()) return;
  Object.assign(Home, { money: true, ym: isoMonth(new Date()), day: 0, cat: null });
  if (currentTab !== 'home') showTab('home'); else renderHome();
  homeFlip();
  $('main').scrollTop = 0;
}
/* Money locked, or Home left: forget what was shown and wipe it from the page */
function homeMoneyClose() {
  const was = Home.money;
  Object.assign(Home, { money: false, ym: null, day: 0, cat: null, D: null });
  if (!was) return;
  $('homeBody').innerHTML = '';
  if (currentTab === 'home') { renderHome(); homeFlip(); }
}
function homeGate() {
  if (window.GHOST) { ghostCrash(true); return; }
  if (finUnlocked()) { homeMoneyOpen(); return; }
  if (Fin.key && Fin.scope === 'docs') lockFinance(true);
  Fin.wantScope = null; pendingAfterUnlock = homeMoneyOpen;
  openVault();
}
function homeHubTap() {
  if (homeMoneyOk()) { Home.day = 0; homeSelect(); return; }
  Home.taps++; clearTimeout(Home.tapT); Home.tapT = setTimeout(() => { Home.taps = 0; }, 2000);
  if (Home.taps >= 3) { Home.taps = 0; homeGate(); return; }
  homePick(0);
}

/* ---------- render + actions ---------- */
function renderHome() {
  const box = $('homeBody'); if (!box) return;
  if (Home.money && !finUnlocked()) Home.money = false;
  if (homeMoneyOk()) { box.innerHTML = homeBack(); homeMoneySide(); } else { box.innerHTML = homeFront(); homeSide(); }
  homeMarkSel(homeMoneyOk() ? Home.day - 1 : Home.sel); if ($('hmTown')) homeTownScroll();
  box.insertAdjacentHTML('beforeend', '<div class="hm-tip" id="hmTip" role="tooltip"></div>');
}
/* move the hand without redrawing the dial, so it is seen to turn */
function homeSelect() {
  const money = homeMoneyOk(), n = money ? Home.D.nDays : HOME_DAYS, i = money ? Home.day - 1 : Home.sel;
  if (homeStyle() === 'planner') { renderHome(); return; }
  if (homeStyle() !== 'dial') { homeMarkSel(i); if (money) homeMoneySide(); else homeSide(); return; }
  if (i >= 0) homeTurn(i, n);
  $('hmHand').style.transform = `rotate(${Home.ang}deg)`; $('hmDial').setAttribute('aria-valuenow', Math.max(1, i + 1));
  if (money) homeMoneySide(); else homeSide();
}
function homePick(i) {
  if (homeMoneyOk()) { if (Home.day === i + 1) return; Home.day = i + 1; } else { if (Home.sel === i) return; Home.sel = i; }
  homeSelect();
}
function homeAt(e) {   // which day of the dial is under the pointer (-1: none)
  const d = $('hmDial'); if (!d || !d.contains(e.target) || e.target.closest('#hmHub')) return -1;
  const b = d.getBoundingClientRect(), x = e.clientX - b.left - b.width / 2, y = e.clientY - b.top - b.height / 2, r = Math.hypot(x, y) / b.width * 400, n = +d.dataset.n;
  if (r > 200 || r < 76) return -1;
  return Math.round(((Math.atan2(y, x) * 180 / Math.PI + 450) % 360) / (360 / n)) % n;
}
{ const box = $('homeBody'); let drag = false;
  box.addEventListener('pointerdown', e => { const i = homeAt(e); drag = i >= 0 && e.pointerType === 'mouse'; });
  box.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    const i = homeAt(e), tip = $('hmTip'), src = e.target.closest('[data-tip]'); if (!tip) return;
    if (drag && i >= 0) homePick(i);
    let say = src ? src.dataset.tip : '';
    if (i >= 0) { const m = homeMoneyOk(); say = m ? `${rs(Home.D.perDay[i])} on ${fmtDate(Home.ym + '-' + String(i + 1).padStart(2, '0'))}` : `${fmtDate(Home.days[i].iso)}: ${Home.days[i].items.length || 'nothing'} due`; }
    tip.textContent = say; tip.classList.toggle('on', !!say);
    if (say) { const b = box.getBoundingClientRect(); tip.style.left = Math.min(Math.max(80, e.clientX - b.left), b.width - 80) + 'px'; tip.style.top = (e.clientY - b.top - 14) + 'px'; }
  });
  box.addEventListener('pointerleave', () => { const t = $('hmTip'); if (t) t.classList.remove('on'); });
  window.addEventListener('pointerup', () => { drag = false; });
  box.addEventListener('keydown', e => {
    if (e.target.id !== 'hmDial') return;
    const n = +e.target.dataset.n, cur = homeMoneyOk() ? Home.day - 1 : Home.sel, to = { ArrowRight: cur + 1, ArrowUp: cur + 1, ArrowLeft: cur - 1, ArrowDown: cur - 1, Home: 0, End: n - 1 }[e.key];
    if (to == null) return; e.preventDefault(); homePick(Math.min(n - 1, Math.max(0, to)));
  });
  box.addEventListener('click', e => {
    const i = homeAt(e); if (i >= 0) { homePick(i); return; }
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset; if (d.hmi != null) { homePick(+d.hmi); return; }
    const seg = s => { setPref('moneySeg', s); showTab('money'); };
    if (b.id === 'hmHub') homeHubTap();
    else if (b.id === 'hmLock') lockFinance();
    else if (d.hmdone) { if (d.step != null) toggleStep(d.hmdone + '|' + d.step); else completeWithUndo(d.hmdone); }
    else if (d.hm === 'task') previewTask(d.id);
    else if (d.hm === 'date') openDate(d.id);
    else if (d.hm === 'doc') showDoc(d.id);
    else if (d.hm === 'note') previewNote(d.id);
    else if (d.hm === 'fin') openFin(d.id);
    else if (d.hmstep) homePick(Math.min(HOME_DAYS - 1, Math.max(0, Home.sel + +d.hmstep)));
    else if (d.hmweek) homePick(+d.hmweek * 7);
    else if (d.hmday) homePick(+d.hmday);
    else if (d.hmmonth) { Home.month = d.hmmonth; renderHome(); }
    else if (d.hmtab) showTab(d.hmtab);
    else if (homeMoneyOk()) {
      if (d.hmym) { Home.ym = monthAdd(Home.ym, +d.hmym); Home.day = 0; renderHome(); }
      else if (d.hmgo) { Home.ym = d.hmgo; Home.day = 0; renderHome(); }
      else if (d.hmcat != null) { Home.cat = d.hmcat && d.hmcat !== Home.cat ? d.hmcat : null; Home.day = 0; renderHome(); }
      else if (d.hmudh) { Udh.person = d.hmudh; seg('udhaar'); }
      else if (d.hmseg) seg(d.hmseg);
    }
  });
}
