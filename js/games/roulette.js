/* ============================================================
   European Roulette — single zero, 37 pockets.
   Bets: straight-up numbers, columns, dozens and even-money
   (red/black, odd/even, low/high).
   Rig: the winning number is picked from the set that gives the
   player the best (win) or worst (loss) net result.
   ============================================================ */
(function () {
'use strict';
const { $, $$, UI, Store, Rig, choice } = window.CasinoCore;

const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const MIN_BET = 1;

/* spot definitions: id -> {label, test(n), pay (profit multiple)} */
function spotDef(id) {
  if (id.startsWith('n:')) {
    const n = +id.slice(2);
    return { label: String(n), test: x => x === n, pay: 35 };
  }
  if (id.startsWith('col:')) {
    const c = +id.slice(4);
    return { label: 'Column ' + c, test: n => n > 0 && (n - 1) % 3 === (c - 1), pay: 2 };
  }
  if (id.startsWith('dz:')) {
    const d = +id.slice(3);
    const lo = (d - 1) * 12 + 1, hi = d * 12;
    return { label: 'Dozen ' + d + ' (' + lo + '–' + hi + ')', test: n => n >= lo && n <= hi, pay: 2 };
  }
  const map = {
    red: { label: 'Red', test: n => RED.has(n), pay: 1 },
    black: { label: 'Black', test: n => n > 0 && !RED.has(n), pay: 1 },
    even: { label: 'Even', test: n => n > 0 && n % 2 === 0, pay: 1 },
    odd: { label: 'Odd', test: n => n > 0 && n % 2 === 1, pay: 1 },
    low: { label: '1–18', test: n => n >= 1 && n <= 18, pay: 1 },
    high: { label: '19–36', test: n => n >= 19 && n <= 36, pay: 1 }
  };
  return map[id];
}

const state = {
  bets: {},        // spotId -> amount
  chipVal: 10,
  spinning: false,
  last: null,      // {n, delta}
  wheelAngle: 0
};

function totalBet() { return Object.values(state.bets).reduce((a, b) => a + b, 0); }

function netFor(n) {
  let ret = 0;
  for (const id in state.bets) {
    const d = spotDef(id);
    if (d && d.test(n)) ret += state.bets[id] * (d.pay + 1);
  }
  return ret - totalBet();
}

function pickRiggedNumber(mode) {
  const nets = [];
  for (let n = 0; n <= 36; n++) nets.push({ n: n, net: netFor(n) });
  if (mode === 'win') {
    const wins = nets.filter(x => x.net > 0);
    if (wins.length) return choice(wins).n;
    return nets.reduce((a, b) => b.net > a.net ? b : a).n;
  }
  if (mode === 'loss') {
    const losses = nets.filter(x => x.net < 0);
    if (losses.length) return choice(losses).n;
    return nets.reduce((a, b) => b.net < a.net ? b : a).n;
  }
  return Math.floor(Math.random() * 37); // 0..36 uniform
}

function spin() {
  if (state.spinning) return;
  const tb = totalBet();
  if (tb <= 0) { UI.toast('Place at least one chip on the table.', 'err'); return; }
  state.spinning = true;
  render();

  const mode = Rig.roll('roulette');
  const n = pickRiggedNumber(mode);

  const wheel = $('#rl-wheel');
  const orbit = $('#rl-orbit');
  // The wheel lands so pocket n is at the top; the ball counter-spins
  // and also ends at the top — both decelerate together.
  const seg = 360 / 37;
  const pocketAngle = n * seg + seg / 2;            // pocket n position (from top)
  const w = state.wheelAngle;
  const wFinal = w + 5 * 360 + (((360 - pocketAngle - w) % 360 + 360) % 360);
  state.wheelAngle = wFinal;
  const bFinal = -4 * 360;                          // 4 counter-clockwise turns, ends at top
  if (wheel) wheel.style.transform = 'rotate(' + wFinal + 'deg)';
  if (orbit) orbit.style.transform = 'rotate(' + bFinal + 'deg)';

  setTimeout(() => {
    // settle
    const red = RED.has(n);
    let ret = 0;
    const detail = [];
    for (const id in state.bets) {
      const d = spotDef(id);
      if (d && d.test(n)) {
        const win = state.bets[id] * (d.pay + 1);
        ret += win;
        detail.push(d.label + ' pays +' + UI.fmt(win - state.bets[id]));
      }
    }
    const staked = tb;
    if (ret > 0) Store.earn(ret);
    const net = ret - staked;
    Store.record('roulette', net > 0);
    state.last = { n: n, net: net, red: red, detail: detail.join(' · ') };
    state.bets = {};
    state.spinning = false;
    render();
    UI.toast(net > 0 ? 'Won +' + UI.fmt(net) + ' chips!' : (net === 0 ? 'No change.' : 'Lost ' + UI.fmt(-net) + ' chips.'), net > 0 ? 'ok' : (net < 0 ? 'err' : ''));
  }, 4400);
}

function render() {
  const body = $('#body-roulette');
  if (!body) return;

  // build number grid: rows of 3 (bottom row 1-2-3 ... top 34-35-36)
  let cells = '<div class="rl-cell zero" data-id="n:0">0</div>';
  for (let row = 11; row >= 0; row--) {
    // row 11 -> numbers 34,35,36 (display top); columns: 1..3 => col index
    for (let col = 0; col < 3; col++) {
      const n = row * 3 + col + 1;
      const cls = RED.has(n) ? 'red-cell' : 'black-cell';
      const on = state.bets['n:' + n] ? ' bet-on' : '';
      const bet = state.bets['n:' + n] ? ' data-bet="' + UI.fmt(state.bets['n:' + n]) + '"' : '';
      cells += '<div class="rl-cell ' + cls + on + '" data-id="n:' + n + '"' + bet + '>' + n + '</div>';
    }
  }

  const cols = [1, 2, 3].map(c => {
    const on = state.bets['col:' + c] ? ' bet-on' : '';
    const b = state.bets['col:' + c] ? ' data-bet="' + UI.fmt(state.bets['col:' + c]) + '"' : '';
    return '<div class="rl-cell" data-id="col:' + c + '"' + on + b + '>2 to 1<br><small>col ' + c + '</small></div>';
  }).join('');
  const dozens = [1, 2, 3].map(d => {
    const on = state.bets['dz:' + d] ? ' bet-on' : '';
    const b = state.bets['dz:' + d] ? ' data-bet="' + UI.fmt(state.bets['dz:' + d]) + '"' : '';
    return '<div class="rl-cell" data-id="dz:' + d + '"' + on + b + '>' + (d === 1 ? '1–12' : d === 2 ? '13–24' : '25–36') + '</div>';
  }).join('');
  const outs = ['low', 'even', 'red', 'black', 'odd', 'high'].map(o => {
    const d = spotDef(o);
    const on = state.bets[o] ? ' bet-on' : '';
    const b = state.bets[o] ? ' data-bet="' + UI.fmt(state.bets[o]) + '"' : '';
    const extra = o === 'red' ? ' red-cell' : o === 'black' ? ' black-cell' : '';
    return '<div class="rl-cell' + extra + on + '" data-id="' + o + '"' + b + '>' + d.label + '</div>';
  }).join('');

  const lastHtml = state.last
    ? '<div class="rl-result">Last: <span class="num ' + (state.last.n === 0 ? 'green' : state.last.red ? 'red' : '') + '">' + state.last.n + '</span>' +
      '<div class="muted" style="font-size:14px;font-weight:600">' + (state.last.detail || (state.last.net > 0 ? 'Won +' + UI.fmt(state.last.net) : state.last.net < 0 ? 'Lost ' + UI.fmt(-state.last.net) : 'Push')) + '</div></div>'
    : '<div class="rl-result muted">Place your chips, then spin.</div>';

  body.innerHTML =
    '<div class="rl-wrap">' +
      '<div class="rl-wheel-box">' +
        '<div class="rl-wheel" id="rl-wheel" style="transform:rotate(' + (state.wheelAngle || 0) + 'deg);transition:none">' +
        '<div class="rl-orbit" id="rl-orbit"><div class="rl-ball" id="rl-ball"></div></div><div class="rl-hub">0</div></div>' +
        lastHtml +
      '</div>' +
      '<div class="rl-table felt" style="padding:14px">' +
        '<div class="rl-grid">' + cells + '</div>' +
        '<div class="rl-cols">' + cols + '</div>' +
        '<div class="rl-dozens">' + dozens + '</div>' +
        '<div class="rl-outside">' + outs + '</div>' +
      '</div>' +
    '</div>' +
    '<div class="panel" style="margin-top:16px">' +
      '<div class="row between">' +
        '<div id="rl-chips"></div>' +
        '<div class="row">' +
          '<strong class="gold">Bet: ' + UI.fmt(totalBet()) + '</strong>' +
          '<button class="btn btn-ghost btn-sm" id="rl-clear"' + (state.spinning ? ' disabled' : '') + '>Clear</button>' +
          '<button class="btn btn-gold" id="rl-spin"' + (state.spinning ? ' disabled' : '') + '>🎡 Spin (' + UI.fmt(totalBet()) + ')</button>' +
          '<span class="muted">Balance: ' + UI.fmt(Store.balance()) + '</span>' +
        '</div>' +
      '</div>' +
      '<p class="admin-note">European single-zero wheel (house edge 2.7%). Straight numbers pay 35:1, columns &amp; dozens 2:1, even-money bets 1:1. Minimum chip ' + MIN_BET + '.</p>' +
    '</div>';

  const bar = UI.chips([1, 5, 10, 25, 50, 100], 10, v => { state.chipVal = v; });
  state.chipVal = bar.get();
  $('#rl-chips').appendChild(bar.root);

  // re-enable transitions on the freshly placed wheel (it was snap-placed)
  const wl = $('#rl-wheel');
  if (wl) wl.style.transition = '';

  $$('.rl-cell', body).forEach(c => c.addEventListener('click', () => {
    if (state.spinning) return;
    const id = c.dataset.id;
    const amt = state.chipVal || 10;
    if (!state.bets[id]) {
      if (!Store.spend(amt)) { UI.toast('Not enough chips!', 'err'); return; }
      state.bets[id] = amt;
    } else {
      if (!Store.spend(amt)) { UI.toast('Not enough chips!', 'err'); return; }
      state.bets[id] += amt;
    }
    render();
  }));

  $('#rl-clear').addEventListener('click', () => {
    if (state.spinning) return;
    const tb = totalBet();
    if (tb > 0) Store.earn(tb);
    state.bets = {};
    render();
  });
  $('#rl-spin').addEventListener('click', spin);
}

Games.roulette = {
  id: 'roulette',
  meta: { name: 'Roulette', icon: '🎡', desc: 'European single-zero wheel. Red, black, a straight up number — place your chips.' },
  howto:
    '<h4>Objective</h4><p>Predict where the ball lands on a single-zero European wheel (numbers 0–36).</p>' +
    '<h4>How to play</h4><ol><li>Choose a chip size below the table.</li><li>Click any spot to add chips: a <strong>number</strong> (35:1), a <strong>column</strong> or <strong>dozen</strong> (2:1), or an even-money bet — red/black, odd/even, 1–18/19–36 (1:1). Click a spot repeatedly to add more chips.</li><li>Press <span class="kbd">Spin</span>. Press <span class="kbd">Clear</span> to take your chips back before spinning.</li></ol>' +
    '<h4>Payouts</h4><table><tr><th>Bet</th><th>Pays (profit)</th></tr>' +
    '<tr><td>Straight up (one number)</td><td>35 : 1</td></tr>' +
    '<tr><td>Column / Dozen</td><td>2 : 1</td></tr>' +
    '<tr><td>Red, Black, Odd, Even, 1–18, 19–36</td><td>1 : 1</td></tr></table>' +
    '<p>0 is green and only wins a straight-up bet. European wheel = one zero = 2.7% house edge.</p>' +
    '<p class="muted">Minimum chip: ' + MIN_BET + ' chip.</p>',
  init() { state.bets = {}; state.last = null; state.spinning = false; state.chipVal = 10; },
  enter() { render(); },
  leave() {
    if (!state.spinning) {
      const tb = totalBet();
      if (tb > 0) Store.earn(tb);
      state.bets = {};
    }
  }
};

})();
