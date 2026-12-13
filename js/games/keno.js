/* ============================================================
   Keno — pick up to 10 numbers from 80, 20 are drawn.
   Paytable is generated at runtime per pick count so the
   expected return stays around 90% of stake.
   Rig: the draw is constructed to hit (or miss) the required
   number of the player's picks.
   ============================================================ */
(function () {
'use strict';
const { $, $$, UI, Store, Rig, kenoPaytable } = window.CasinoCore;

const MIN_BET = 1;
const MAX_PICKS = 10;
const DRAWN = 20;

const state = {
  picks: new Set(),
  drawn: [],
  chipVal: 10,
  phase: 'pick',      // pick | drawing | over
  result: null,
  timers: []
};

const PAYTABLES = {}; // k -> {w, pay, winHit}
for (let k = 1; k <= MAX_PICKS; k++) PAYTABLES[k] = kenoPaytable(k);

function kenoDraw(forced) {
  const all = [];
  for (let n = 1; n <= 80; n++) all.push(n);
  if (forced === 'win' || forced === 'loss') {
    const k = state.picks.size;
    const pt = PAYTABLES[k];
    const need = pt.winHit;
    if (need > 0) {
      const playerNums = Array.from(state.picks);
      const others = all.filter(n => !state.picks.has(n));
      if (forced === 'win' && need <= k && others.length >= DRAWN - need) {
        const hits = shufflePick(playerNums, need);
        const rest = shufflePick(others, DRAWN - need);
        return shufflePick(hits.concat(rest), DRAWN);
      }
      if (forced === 'loss' && others.length >= DRAWN) {
        return shufflePick(others, DRAWN);
      }
    }
  }
  return shufflePick(all, DRAWN);
}

function shufflePick(arr, n) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a.slice(0, n);
}

function startDraw() {
  if (state.phase !== 'pick') return;
  const k = state.picks.size;
  if (k < 1) { UI.toast('Pick at least one number.', 'err'); return; }
  const stake = state.chipVal || MIN_BET;
  if (stake < MIN_BET) { UI.toast('Minimum bet is ' + MIN_BET + '.', 'err'); return; }
  if (!Store.spend(stake)) { UI.toast('Not enough chips!', 'err'); return; }

  state.stake = stake;
  state.phase = 'drawing';
  state.drawn = [];
  state.result = null;
  state.timers.forEach(clearTimeout);
  state.timers = [];

  const mode = Rig.roll('keno');
  const draw = kenoDraw(mode === 'natural' ? 'natural' : mode);
  state.fullDraw = draw;

  draw.forEach((n, i) => {
    const t = setTimeout(() => {
      state.drawn.push(n);
      const cell = $('.knum[data-n="' + n + '"]');
      if (cell) cell.classList.add('drawn', 'draw-anim');
      const list = $('#keno-list');
      if (list) {
        const hit = state.picks.has(n);
        list.insertAdjacentHTML('beforeend', '<span class="kball' + (hit ? ' hit' : '') + '">' + n + '</span>');
      }
      if (i === draw.length - 1) settle();
    }, 90 + i * 90);
    state.timers.push(t);
  });
  render();
}

function settle() {
  const k = state.picks.size;
  const pt = PAYTABLES[k];
  let hits = 0;
  state.picks.forEach(n => { if (state.drawn.indexOf(n) >= 0) hits++; });
  const mult = pt.pay[hits] || 0;
  const ret = Math.round(state.stake * mult * 100) / 100;
  if (ret > 0) Store.earn(ret);
  const net = ret - state.stake;
  Store.record('keno', net > 0);
  state.phase = 'over';
  state.result = {
    hits: hits, mult: mult, ret: ret, net: net,
    winHit: pt.winHit
  };
  UI.toast(net > 0 ? 'Hit ' + hits + ' — won +' + UI.fmt(net) + '!' : (net === 0 ? 'Push.' : 'Missed — ' + UI.fmt(-net) + ' lost.'), net > 0 ? 'ok' : (net < 0 ? 'err' : ''));
  render();
}

function render() {
  const body = $('#body-keno');
  if (!body) return;
  const k = state.picks.size;
  const pt = PAYTABLES[Math.max(1, k)];

  let cells = '';
  for (let n = 1; n <= 80; n++) {
    const picked = state.picks.has(n) ? ' picked' : '';
    const drawn = state.drawn.indexOf(n) >= 0 ? ' drawn' : '';
    cells += '<div class="knum' + picked + drawn + '" data-n="' + n + '">' + n + '</div>';
  }

  let payRows = '';
  if (k >= 1) {
    for (let h = 0; h <= k; h++) {
      const m = pt.pay[h];
      const hot = state.phase === 'over' && state.result && state.result.hits === h ? ' class="hot"' : '';
      payRows += '<tr' + hot + '><td>' + h + ' hit' + (h === 1 ? '' : 's') + '</td><td>' +
        (m ? m + '×' : '—') + '</td></tr>';
    }
  }

  const res = state.result;
  const banner = res
    ? UI.banner('Draw complete: ' + res.hits + ' hit' + (res.hits === 1 ? '' : 's') +
        (res.mult ? ' → ' + res.mult + '× on ' + UI.fmt(state.stake) + ' = ' + UI.fmt(res.ret) : ' — no payout') +
        (res.net > 0 ? ' · +' + UI.fmt(res.net) : res.net < 0 ? ' · ' + UI.fmt(res.net) : ''),
        res.net > 0 ? 'win' : res.net < 0 ? 'lose' : 'push')
    : '';

  body.innerHTML =
    '<div class="keno-wrap">' +
      '<div class="keno-main panel">' +
        '<div class="row between" style="margin-bottom:12px">' +
          '<strong>Numbers picked: <span class="gold">' + k + '/' + MAX_PICKS + '</span></strong>' +
          '<div class="row">' +
            '<button class="btn btn-ghost btn-sm" id="keno-clear"' + (state.phase === 'drawing' ? ' disabled' : '') + '>Clear</button>' +
            '<button class="btn btn-ghost btn-sm" id="keno-quick"' + (state.phase === 'drawing' ? ' disabled' : '') + '>⚡ Quick pick</button>' +
          '</div>' +
        '</div>' +
        '<div class="keno-grid">' + cells + '</div>' +
        banner +
      '</div>' +
      '<div class="keno-side">' +
        '<div class="panel">' +
          '<div class="row between"><span class="muted">Stake</span><strong class="gold">' + UI.fmt(state.chipVal) + '</strong></div>' +
          '<div id="keno-chips" style="margin-top:10px"></div>' +
          '<button class="btn btn-gold btn-lg" id="keno-go" style="width:100%;margin-top:12px"' +
            (state.phase === 'drawing' ? ' disabled' : '') + '>' +
            (state.phase === 'over' ? 'Play again' : '🎱 Draw 20 balls') + '</button>' +
          '<div class="muted" style="font-size:12.5px;margin-top:8px">Balance: ' + UI.fmt(Store.balance()) + '</div>' +
        '</div>' +
        '<div class="panel">' +
          '<h4 style="margin:0 0 8px;color:var(--gold);font-size:14px">Payout table' + (k >= 1 ? ' (' + k + ' picks)' : '') + '</h4>' +
          (k >= 1 ? '<table class="paytable"><tr><th>Result</th><th>Pays</th></tr>' + payRows + '</table>' +
            '<div class="admin-note">Numbers drawn so far:</div>' +
            '<div class="keno-drawn-list" id="keno-list">' +
              state.drawn.map(n => '<span class="kball' + (state.picks.has(n) ? ' hit' : '') + '">' + n + '</span>').join('') +
            '</div>'
            : '<div class="muted" style="font-size:13px">Pick numbers to see the payout table. Returns about 90% of stakes long-term.</div>') +
        '</div>' +
      '</div>' +
    '</div>';

  const bar = UI.chips([1, 5, 10, 25, 50, 100], 10, v => { state.chipVal = v; });
  state.chipVal = bar.get();
  $('#keno-chips').appendChild(bar.root);

  $$('.knum', body).forEach(c => c.addEventListener('click', () => {
    if (state.phase === 'drawing') return;
    const n = +c.dataset.n;
    if (state.phase === 'over') { // starting a new pick round
      state.phase = 'pick'; state.drawn = []; state.result = null;
      state.picks.clear();
    }
    if (state.picks.has(n)) state.picks.delete(n);
    else {
      if (state.picks.size >= MAX_PICKS) { UI.toast('Maximum ' + MAX_PICKS + ' picks.', 'err'); return; }
      state.picks.add(n);
    }
    render();
  }));

  $('#keno-clear').addEventListener('click', () => {
    if (state.phase === 'drawing') return;
    state.picks.clear();
    if (state.phase === 'over') { state.phase = 'pick'; state.drawn = []; state.result = null; }
    render();
  });
  $('#keno-quick').addEventListener('click', () => {
    if (state.phase === 'drawing') return;
    state.picks.clear();
    const nums = [];
    for (let n = 1; n <= 80; n++) nums.push(n);
    shufflePick(nums, MAX_PICKS).forEach(n => state.picks.add(n));
    if (state.phase === 'over') { state.phase = 'pick'; state.drawn = []; state.result = null; }
    render();
  });
  $('#keno-go').addEventListener('click', () => {
    if (state.phase === 'over') { state.phase = 'pick'; state.drawn = []; state.result = null; render(); return; }
    startDraw();
  });
}

Games.keno = {
  id: 'keno',
  meta: { name: 'Keno', icon: '🎱', desc: 'Pick up to 10 lucky numbers, 20 balls drop. Hits pay up to thousands×.' },
  howto:
    '<h4>Objective</h4><p>Pick up to <strong>10 numbers</strong> from 1–80. Twenty balls are drawn — every pick you matched is a hit, and hits pay multipliers of your stake.</p>' +
    '<h4>How to play</h4><ol><li>Click numbers on the grid (or use <span class="kbd">Quick pick</span>).</li><li>Choose a chip size for your stake.</li><li>Press <span class="kbd">Draw 20 balls</span> and watch the numbers land.</li></ol>' +
    '<h4>Payouts</h4><p>The payout table is shown next to the grid for your current pick count — more picks means you need more hits to profit, but the top prizes grow too. The game returns about <strong>90%</strong> of all stakes long-term (a ~10% house edge).</p>' +
    '<h4>Example</h4><p>Pick 5 numbers, stake 10. If 3 hit and the table pays 3 hits at 2.5×, you get 25 chips back (15 profit).</p>' +
    '<p class="muted">Minimum stake: ' + MIN_BET + ' chip · max ' + MAX_PICKS + ' picks.</p>',
  init() {
    state.picks = new Set(); state.drawn = []; state.phase = 'pick';
    state.result = null; state.chipVal = 10; state.fullDraw = null;
    state.timers.forEach(clearTimeout); state.timers = [];
  },
  enter() { render(); },
  leave() {
    // finish the draw instantly if the player navigates away mid-draw
    if (state.phase === 'drawing') {
      state.timers.forEach(clearTimeout);
      state.timers = [];
      if (state.fullDraw) state.drawn = state.fullDraw.slice();
      settle();
    }
  }
};

})();
