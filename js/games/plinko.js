/* ============================================================
   Plinko — drop a ball through 10 rows of pegs into an
   11-slot multiplier board. Three risk levels.
   Rig: the landing slot is chosen from the winning (or losing)
   half of the board, weighted by each slot's natural odds.
   ============================================================ */
(function () {
'use strict';
const { $, $$, UI, Store, Rig } = window.CasinoCore;

const MIN_BET = 1;
const ROWS = 10;
const SLOTS = ROWS + 1;

/* natural probability of landing in slot s (binomial / 2^ROWS) */
function slotProb(s) { return binomCoeff(ROWS, s) / Math.pow(2, ROWS); }
function binomCoeff(n, k) {
  k = Math.min(k, n - k);
  let r = 1;
  for (let i = 1; i <= k; i++) r = r * (n - k + i) / i;
  return r;
}

const RISKS = {
  low: {
    label: 'Low',
    mult: [9, 4, 2, 1.1, 0.75, 0.45, 0.75, 1.1, 2, 4, 9]
  },
  medium: {
    label: 'Medium',
    mult: [20, 6.5, 2.5, 1.15, 0.55, 0.35, 0.55, 1.15, 2.5, 6.5, 20]
  },
  high: {
    label: 'High',
    mult: [50, 12, 3.5, 0.9, 0.25, 0, 0.25, 0.9, 3.5, 12, 50]
  }
};

const state = {
  risk: 'medium',
  chipVal: 10,
  dropping: false,
  path: null,       // array of 0/1 moves (L/R)
  landSlot: -1,
  result: null,
  timers: []
};

function buildBoard() {
  const board = $('#pl-board');
  if (!board) return;
  // pegs
  let html = '';
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c <= r; c++) {
      const x = pegX(r, c), y = pegY(r);
      html += '<div class="pl-peg" data-r="' + r + '" data-c="' + c + '" style="left:' + x + '%;top:' + y + '%"></div>';
    }
  }
  html += '<div class="pl-ball" id="pl-ball"></div>';
  const mult = RISKS[state.risk].mult;
  html += '<div class="pl-slots">' + mult.map((m, i) => {
    const cls = m >= 2 ? 'hi' : m >= 1 ? 'mid' : 'lo';
    return '<div class="pl-slot ' + cls + '" data-s="' + i + '">' + (m === 0 ? '0×' : m + '×') + '</div>';
  }).join('') + '</div>';
  board.innerHTML = html;
}

function pegX(r, c) { return 50 + (c - r / 2) * (100 / SLOTS); }
function pegY(r) { return 6 + r * (68 / ROWS); } // slots occupy bottom ~17%

function chooseSlot(mode) {
  const mult = RISKS[state.risk].mult;
  if (mode === 'win' || mode === 'loss') {
    const idxs = [];
    for (let s = 0; s < SLOTS; s++) {
      const good = mult[s] > 1;
      if ((mode === 'win' && good) || (mode === 'loss' && !good)) idxs.push(s);
    }
    if (idxs.length) {
      // weight by natural probability so the board still "feels" natural
      const total = idxs.reduce((a, s) => a + slotProb(s), 0);
      let r = Math.random() * total;
      for (const s of idxs) { r -= slotProb(s); if (r <= 0) return s; }
      return idxs[idxs.length - 1];
    }
  }
  // natural: random path
  let s = 0;
  for (let i = 0; i < ROWS; i++) if (Math.random() < 0.5) s++;
  return s;
}

/* any path that lands in slot s: exactly s right-moves in10 rows */
function pathFor(slot) {
  const moves = [];
  for (let i = 0; i < ROWS; i++) moves.push(i < slot ? 1 : 0); // hmm: need exactly `slot` ones
  // spread them out: shuffle with fixed count
  for (let i = moves.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = moves[i]; moves[i] = moves[j]; moves[j] = t;
  }
  return moves;
}

function drop() {
  if (state.dropping) return;
  const stake = state.chipVal || MIN_BET;
  if (stake < MIN_BET) { UI.toast('Minimum bet is ' + MIN_BET + '.', 'err'); return; }
  if (!Store.spend(stake)) { UI.toast('Not enough chips!', 'err'); return; }
  state.stake = stake;
  state.dropping = true;
  state.result = null;

  const mode = Rig.roll('plinko');
  const slot = chooseSlot(mode);
  state.landSlot = slot;
  state.path = pathFor(slot);
  render();

  animateDrop(slot, state.path);
}

function animateDrop(slot, path) {
  const ball = $('#pl-ball');
  if (!ball) { finishDrop(slot); return; }
  state.timers.forEach(clearTimeout);
  state.timers = [];

  let r = 0, c = 0;
  ball.style.display = 'block';
  ball.style.left = pegX(0, 0) + '%';
  ball.style.top = pegY(0) + '%';

  const stepMs = 150;
  function step() {
    if (r >= ROWS) {
      // fall into the slot (slot centre aligns with the bottom peg column)
      ball.style.transition = 'top .3s ease, left .3s ease';
      ball.style.left = slotX(slot) + '%';
      ball.style.top = '90%';
      const t2 = setTimeout(() => finishDrop(slot), 340);
      state.timers.push(t2);
      return;
    }
    const dir = path[r];
    const nr = r + 1, nc = c + dir;
    // highlight the peg we are leaving
    const peg = $('.pl-peg[data-r="' + r + '"][data-c="' + c + '"]');
    if (peg) { peg.classList.add('hot'); setTimeout(() => peg.classList.remove('hot'), 400); }
    ball.style.transition = 'left .14s linear, top .14s linear';
    ball.style.left = pegX(nr, nc) + '%';
    ball.style.top = pegY(nr) + '%';
    r = nr; c = nc;
    const t = setTimeout(step, stepMs);
    state.timers.push(t);
  }
  const t0 = setTimeout(step, 150);
  state.timers.push(t0);
}

function slotX(s) { return pegX(ROWS, s); }

function finishDrop(slot) {
  const mult = RISKS[state.risk].mult[slot];
  const stake = state.stake;
  const ret = Math.round(stake * mult * 100) / 100;
  if (ret > 0) Store.earn(ret);
  const net = ret - stake;
  Store.record('plinko', net > 0);
  state.dropping = false;
  state.result = { slot: slot, mult: mult, ret: ret, net: net };
  UI.toast(net > 0 ? 'Landed ' + mult + '× — won +' + UI.fmt(net) + '!' : (mult === 1 ? 'Push.' : 'Landed ' + mult + '× — ' + UI.fmt(-net) + ' lost.'), net > 0 ? 'ok' : (net < 0 ? 'err' : ''));
  render();
  const cell = $('.pl-slot[data-s="' + slot + '"]');
  if (cell) cell.classList.add('win-flash');
}

function render() {
  const body = $('#body-plinko');
  if (!body) return;
  const mult = RISKS[state.risk].mult;

  const riskBtns = Object.keys(RISKS).map(k =>
    '<button class="btn btn-sm ' + (state.risk === k ? 'btn-gold' : 'btn-ghost') + '" data-risk="' + k + '">' +
    RISKS[k].label + '</button>').join('');

  const res = state.result;
  const banner = res
    ? UI.banner('Ball landed in slot ' + res.slot + ' → ' + (res.mult === 0 ? '0× (bust)' : res.mult + '×') +
        ' on ' + UI.fmt(state.stake) + ' = ' + UI.fmt(res.ret) +
        (res.net > 0 ? ' · +' + UI.fmt(res.net) : res.net < 0 ? ' · ' + UI.fmt(res.net) : ''),
        res.net > 0 ? 'win' : res.net < 0 ? 'lose' : 'push')
    : '';

  // estimate EV of current risk
  let ev = 0;
  for (let s = 0; s < SLOTS; s++) ev += mult[s] * slotProb(s);

  body.innerHTML =
    '<div class="pl-wrap">' +
      '<div class="pl-main">' +
        '<div class="pl-board" id="pl-board"></div>' +
        banner +
      '</div>' +
      '<div class="pl-side">' +
        '<div class="panel">' +
          '<div class="muted" style="font-size:12.5px;margin-bottom:6px">RISK LEVEL</div>' +
          '<div class="risk-bar">' + riskBtns + '</div>' +
          '<div class="muted" style="font-size:12.5px;margin:12px 0 6px">STAKE</div>' +
          '<div id="pl-chips"></div>' +
          '<button class="btn btn-gold btn-lg" id="pl-drop" style="width:100%;margin-top:14px"' +
            (state.dropping ? ' disabled' : '') + '>⬇ Drop ball (' + UI.fmt(state.chipVal) + ')</button>' +
          '<div class="muted" style="font-size:12.5px;margin-top:8px">Balance: ' + UI.fmt(Store.balance()) + '</div>' +
        '</div>' +
        '<div class="panel">' +
          '<div class="row between"><strong style="font-size:14px">Multipliers</strong>' +
          '<span class="muted" style="font-size:12px">RTP ~' + Math.round(ev * 100) + '%</span></div>' +
          '<table class="mult-table" style="margin-top:8px"><tr>' +
          mult.map(m => '<td class="' + (m >= 2 ? 'hi' : m >= 1 ? 'mid' : 'lo') + '">' + (m === 0 ? '0' : m) + '</td>').join('') +
          '</tr></table>' +
          '<p class="admin-note">Edge slots are rare but pay big; the middle is common but pays little. Overall return ≈ ' + Math.round(ev * 1000) / 10 + '% of stakes.</p>' +
        '</div>' +
      '</div>' +
    '</div>';

  buildBoard();

  const bar = UI.chips([1, 5, 10, 25, 50, 100], 10, v => { state.chipVal = v; const b = $('#pl-drop'); if (b && !state.dropping) b.textContent = '⬇ Drop ball (' + UI.fmt(v) + ')'; });
  state.chipVal = bar.get();
  $('#pl-chips').appendChild(bar.root);

  body.querySelectorAll('[data-risk]').forEach(b => b.addEventListener('click', () => {
    if (state.dropping) return;
    state.risk = b.dataset.risk;
    state.result = null;
    render();
  }));
  $('#pl-drop').addEventListener('click', drop);
}

Games.plinko = {
  id: 'plinko',
  meta: { name: 'Plinko', icon: '🔻', desc: 'Drop the ball down the pegs — edge slots pay up to 50×. Three risk levels.' },
  howto:
    '<h4>Objective</h4><p>Drop a ball through <strong>10 rows of pegs</strong>. It bounces left or right at each peg and lands in one of 11 slots at the bottom. Each slot has a multiplier — your payout is <span class="kbd">stake × multiplier</span>.</p>' +
    '<h4>How to play</h4><ol><li>Pick a <strong>risk level</strong>: Low, Medium or High.</li><li>Choose a chip size.</li><li>Press <span class="kbd">Drop ball</span> and watch it fall.</li></ol>' +
    '<h4>Risk levels</h4><table><tr><th>Level</th><th>Shape</th></tr>' +
    '<tr><td>Low</td><td>Multipliers up to 9×, most balls return a decent chunk (RTP ~95%)</td></tr>' +
    '<tr><td>Medium</td><td>Up to 20× in the edges, slimmer middle (RTP ~95%)</td></tr>' +
    '<tr><td>High</td><td>Up to 50× but the centre pays 0 — boom or bust (RTP ~95%)</td></tr></table>' +
    '<h4>How the ball moves</h4><p>At every peg the ball goes left or right with 50/50 odds. After 10 rows it must be in one of the 11 slots — the outer slots need 10 straight moves, so they are very rare (1 in 1,024).</p>' +
    '<p class="muted">Minimum bet: ' + MIN_BET + ' chip.</p>',
  init() {
    state.risk = 'medium'; state.dropping = false; state.result = null;
    state.chipVal = 10; state.path = null; state.landSlot = -1;
    state.timers.forEach(clearTimeout); state.timers = [];
  },
  enter() { render(); },
  leave() {
    state.timers.forEach(clearTimeout);
    state.timers = [];
    if (state.dropping) finishDrop(state.landSlot);
  }
};

})();
