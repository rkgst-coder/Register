/* ==========================================================================
   v2.40 — HOME STYLES: five kinds of dashboard, chosen in Settings → Look & Feel (kept on this device)
   Dial lives in home.js. Each style here draws a front (next 30 days) and a back (a month of money).
   They share home.js's figures, lists and lock: the middle / moon / big date is always #hmHub, 3 taps + the code.
   ======================================================================== */
const homeItems = d => `${fmtDate(d.iso)}: ${d.items.length ? d.items.length + ' due' : 'nothing due'}`;
const homeTop = (cls, face) => `<div class="hm-top ${cls}"><div class="hm-l hm-face">${face}</div><section class="hm-side" id="hmSide" aria-live="polite"></section></div>`;
const homeHubBtn = '<button class="hm-hub" id="hmHub" type="button"></button>';
const homeShare = (v, max) => max > 0 ? Math.sqrt(v / max) : 0;                  // big days must not flatten the small ones

const HOME_STYLES = {
  dial: { name: 'Dial', pic: '<circle cx="24" cy="18" r="14"/><circle cx="24" cy="18" r="5"/><path d="M24 4v6M37 14l-5 2M33 28l-4-4"/>' },

  /* ---- a street of 30 buildings at night; every lit window is something due ---- */
  skyline: { name: 'Skyline', pic: '<path d="M6 32V20h6v12M12 32V12h7v20M19 32V23h6v9M25 32V15h7v17M32 32V22h6v10M3 32h42"/><circle cx="39" cy="9" r="4"/>',
    town(list, legend) {
      return homeTop('sky', `<div class="hm-sky">${homeHubBtn}<div class="hm-town" id="hmTown">${list.map((b, i) => `<button data-hmi="${i}" data-tip="${esc(b.tip)}" aria-label="${esc(b.tip)}">${b.body}<b class="${b.now ? 'now' : ''}">${b.n}</b><small>${b.wd}</small></button>`).join('')}</div></div>${legend}`);
    },
    front(days, legend) {
      return this.town(days.map((d, i) => { const x = new Date(d.iso + 'T00:00:00'), L = d.items.slice(0, 7);
        return { n: x.getDate(), wd: 'SMTWTFS'[x.getDay()], now: !i, tip: homeItems(d), body: `<span class="bl${L.length ? '' : ' low'}">${d.items.length > 7 ? `<em>+${d.items.length - 7}</em>` : ''}${L.map(e => homeKey(e.k)).join('')}</span>` }; }), legend);
    },
    back(D) {
      const max = Math.max(0, ...D.perDay), t = todayISO();
      return this.town(D.perDay.map((v, i) => { const iso = homeIso(i);
        return { n: i + 1, wd: 'SMTWTFS'[new Date(iso + 'T00:00:00').getDay()], now: iso === t, tip: `${rs(v)} on ${fmtDate(iso)}`, body: `<span class="bl pay" style="height:${v > 0 ? Math.max(5, Math.round(homeShare(v, max) * 160)) : 0}px"></span>` }; }),
      '<p class="hm-note mid">A taller building means more spent that day (square-root scale).</p>');
    } },

  /* ---- a wall calendar; for money, the stronger the colour the more was spent ---- */
  calendar: { name: 'Calendar', pic: '<rect x="8" y="5" width="32" height="27" rx="2"/><path d="M8 12h32M16 12v20M24 12v20M32 12v20M8 19h32M8 26h32"/>',
    grid(first, cells) {
      const pad = (new Date(first + 'T00:00:00').getDay() + 6) % 7;
      return `<div class="hm-cal"><i class="wd">Mon</i><i class="wd">Tue</i><i class="wd">Wed</i><i class="wd">Thu</i><i class="wd">Fri</i><i class="wd">Sat</i><i class="wd">Sun</i>${'<i></i>'.repeat(pad)}${cells.join('')}</div>`;
    },
    front(days, legend) {
      return homeTop('cal', `<div class="hm-date">${homeHubBtn}${legend}</div>${this.grid(days[0].iso, days.map((d, i) => { const n = +d.iso.slice(8);
        return `<button data-hmi="${i}" class="${i ? '' : 'now'}" data-tip="${esc(homeItems(d))}" aria-label="${esc(homeItems(d))}"><b>${n === 1 ? '1 ' + esc(monthShort(d.iso.slice(0, 7)).slice(0, 3)) : n}</b>
          <span class="mk">${d.items.slice(0, 3).map(e => homeKey(e.k)).join('')}${d.items.length > 3 ? `<em>+${d.items.length - 3}</em>` : ''}</span>
          <span class="tt">${d.items.slice(0, d.items.length > 3 ? 2 : 3).map(e => `<span>${homeKey(e.k)}<u>${esc(e.t)}</u></span>`).join('')}${d.items.length > 3 ? `<em>${d.items.length - 2} more</em>` : ''}</span></button>`; }))}`);
    },
    back(D) {
      const max = Math.max(0, ...D.perDay), t = todayISO();
      return homeTop('cal', `<div class="hm-date">${homeHubBtn}<p class="hm-note">The stronger the colour, the more was spent.</p></div>${this.grid(Home.ym + '-01', D.perDay.map((v, i) => { const iso = homeIso(i), say = `${rs(v)} on ${fmtDate(iso)}`;
        return `<button data-hmi="${i}" class="heat${iso === t ? ' now' : ''}" style="--h:${v > 0 ? Math.round(10 + homeShare(v, max) * 48) : 0}%" data-tip="${esc(say)}" aria-label="${esc(say)}"><b>${i + 1}</b>${v > 0 ? `<span class="sum">${v >= 1000 ? (v / 1000).toFixed(v < 10000 ? 1 : 0) + 'k' : Math.round(v)}</span>` : ''}</button>`; }))}`);
    } },

  /* ---- what is due circles you: the closer in, the sooner. For money, categories sized by amount ---- */
  orbit: { name: 'Orbit', pic: '<circle cx="24" cy="18" r="4"/><circle cx="24" cy="18" r="9"/><circle cx="24" cy="18" r="15"/><circle cx="33" cy="18" r="2.4" class="f"/><circle cx="13.5" cy="7.5" r="2.4" class="f"/><circle cx="20" cy="26" r="2.4" class="f"/>',
    RINGS: [[0, 0, 97, 9, 'Today'], [1, 7, 127, 13, '7 days'], [8, 14, 157, 16, '14 days'], [15, 29, 185, 20, '30 days']],
    space(inner, rings, legend) {
      return homeTop('orb', `<div class="hm-space"><svg viewBox="0 0 400 400" aria-hidden="true"><circle cx="200" cy="200" r="198" class="hm-disc"/>${rings}</svg><div class="hm-planets">${inner}</div>${homeHubBtn}</div>${legend}`);
    },
    at: (r, a) => homePt(r, a).map(v => (v / 4).toFixed(2) + '%'),
    front(days, legend) {
      let inner = '', rings = '';
      this.RINGS.forEach(([from, to, r, cap, name], k) => {
        const L = days.slice(from, to + 1).flatMap((d, j) => d.items.map(e => ({ e, i: from + j }))), S = L.slice(0, cap), step = 300 / Math.max(1, S.length);
        rings += `<circle cx="200" cy="200" r="${r}" class="hm-ring"/><text x="200" y="${200 - r + 4}" class="hm-rl">${name}${L.length > cap ? ' +' + (L.length - cap) : ''}</text>`;
        S.forEach(({ e, i }, j) => { const [x, y] = this.at(r, 30 + step * (j + .5) + (S.length < 6 ? k * 23 - 30 : 0)), say = `${e.t}, ${e.late ? 'was due ' : ''}${fmtDate(e.iso)}`;
          inner += `<button class="pl" data-hmi="${i}" style="left:${x};top:${y}" data-tip="${esc(say.slice(0, 60))}" aria-label="${esc(say)}">${homeKey(e.k)}</button>`; });
      });
      return this.space(inner, rings, legend);
    },
    back(D) {
      const L = D.cats.slice(0, 12), max = L.length ? L[0][1] : 1;
      return this.space(L.map(([c, v], i) => { const [x, y] = this.at(134, i * 360 / L.length), s = Math.max(4, Math.sqrt(v / max) * 13), say = `${c}: ${rs(v)}`;
        return `<button class="pl cat${Home.cat === c ? ' on' : ''}" data-hmcat="${esc(c)}" style="left:${x};top:${y}" data-tip="${esc(say)}" aria-label="${esc(say)}" aria-pressed="${Home.cat === c}"><i style="width:${s.toFixed(1)}cqw;height:${s.toFixed(1)}cqw"></i><span>${esc(c)}</span></button>`; }).join(''),
      '<circle cx="200" cy="200" r="134" class="hm-ring"/>', '<p class="hm-note mid">Each circle is a category; its area is the amount spent. Tap one to see its entries.</p>');
    } },

  /* ---- plain writing: a week to a page; for money, a bank passbook ---- */
  planner: { name: 'Planner', pic: '<path d="M6 6h36M6 6v26M42 6v26M6 32h36M18 6v26M30 6v26"/><path d="M9 12h6M9 17h6M21 12h6M33 12h6M33 17h6M33 22h6" class="t"/>',
    front(days, legend) {
      const w = Math.floor(Home.sel / 7), L = days.slice(w * 7, w * 7 + 7), end = Math.ceil(HOME_DAYS / 7) - 1;
      const item = e => `<div class="it"><button class="hm-go" data-hm="${e.k}" data-id="${esc(e.id)}">${homeKey(e.k)}<span class="t">${esc(e.t)}${e.late ? `<small class="neg">${e.k === 'doc' ? 'expired' : 'due'} ${esc(fmtDate(e.iso))}</small>` : e.s ? `<small>${esc(e.s)}</small>` : ''}</span></button>
        ${e.k === 'task' ? `<button class="hm-tick" data-hmdone="${esc(e.id)}"${e.step != null ? ` data-step="${e.step}"` : ''} aria-label="Mark done: ${esc(e.t)}"></button>` : ''}</div>`;
      return `<div class="hm-face"><div class="hm-date">${homeHubBtn}<div class="hm-h"><button class="hm-nav" data-hmweek="${w - 1}" aria-label="Previous week"${w ? '' : ' disabled'}>‹</button><button class="hm-nav" data-hmweek="${w + 1}" aria-label="Next week"${w < end ? '' : ' disabled'}>›</button></div></div>
        <div class="hm-week">${L.map(d => { const x = new Date(d.iso + 'T00:00:00'); return `<section class="${d.iso === days[0].iso ? 'now' : ''}"><h3><b>${x.getDate()}</b> ${esc(dateFmt(x, { weekday: 'short' }))}</h3><div>${d.items.map(item).join('') || '<p>Free</p>'}</div></section>`; }).join('')}</div>${legend}</div>`;
    },
    back(D) {
      const S = D.F.filter(e => Home.cat ? homeSpend(e) && (e.category || 'Other') === Home.cat : homeSpend(e) || e.kind === 'income').sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.createdAt || 0) - (b.createdAt || 0));
      let run = 0, last = ''; const rows = S.map(e => { const v = (e.kind === 'income' ? 1 : -1) * (+e.amount || 0); run += v; return { e, v, run }; }).reverse();
      return `<div class="hm-face"><div class="hm-date">${homeHubBtn}${homeThree(D)}</div>
        ${rows.length ? `<table class="hm-pass"><thead><tr><th>Date</th><th>Entry</th><th>Amount</th><th>${Home.cat ? 'Total' : 'Left over'}</th></tr></thead><tbody>${rows.slice(0, 40).map(({ e, v, run }) => { const d = e.date === last ? '' : fmtDate(e.date); last = e.date;
          return `<tr><td>${esc(d)}</td><td><button data-hm="fin" data-id="${esc(e.id)}">${esc(e.desc || e.who || 'No description')}<small>${esc(e.category || (v > 0 ? 'Income' : 'Other'))}</small></button></td><td class="${v > 0 ? 'pos' : ''}">${v > 0 ? '+' : '−'}${fmtMoney(v)}</td><td>${rs(Home.cat ? -run : run)}</td></tr>`; }).join('')}</tbody></table>
          <p class="hm-note">${rows.length > 40 ? `The latest 40 of ${rows.length} entries. ` : ''}Investments, transfers and udhaar are in the Ledger.</p><button class="linkbtn" data-hmseg="ledger">Open the Ledger</button>` : '<p class="hm-empty">Nothing entered for this month. Tap + to add an entry.</p>'}</div>`;
    } }
};
const homeStyle = () => HOME_STYLES[prefs.homeStyle] ? prefs.homeStyle : 'dial';
const homeIso = i => Home.ym + '-' + String(i + 1).padStart(2, '0');
/* which day is chosen, on the styles made of buttons */
function homeMarkSel(i) {
  $$('#homeBody [data-hmi]').forEach(b => { const on = +b.dataset.hmi === i; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
}
/* on the phone the street is wider than the screen: keep the chosen building in view */
function homeTownScroll() {
  const t = $('hmTown'); if (!t) return;
  const b = t.querySelector(homeMoneyOk() && !Home.day ? `[data-hmi="${Home.ym === isoMonth(new Date()) ? new Date().getDate() - 1 : 0}"]` : '.on');
  if (b) t.scrollLeft = b.offsetLeft - t.clientWidth / 2 + b.offsetWidth / 2;
}
function homeStylePicker() {
  const box = $('setHomeStyles'); if (!box) return;
  box.innerHTML = Object.entries(HOME_STYLES).map(([k, s]) => `<button type="button" data-hs="${k}" class="${k === homeStyle() ? 'on' : ''}" aria-pressed="${k === homeStyle()}"><svg viewBox="0 0 48 36" aria-hidden="true">${s.pic}</svg>${s.name}</button>`).join('');
}
$('setHomeStyles').addEventListener('click', e => {
  const b = e.target.closest('[data-hs]'); if (!b) return;
  setPref('homeStyle', b.dataset.hs); Home.sel = 0; Home.day = 0; homeStylePicker();
  if (currentTab === 'home') renderHome(); else toast(`Home now uses ${HOME_STYLES[b.dataset.hs].name}.`, 'Open Home', () => { Sheets.close('shSettings'); showTab('home'); });
});
{ const prev = Sheets.onOpen.shSettings; Sheets.onOpen.shSettings = () => { if (prev) prev(); homeStylePicker(); }; }
