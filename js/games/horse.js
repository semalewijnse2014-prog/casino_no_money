/* ============================================================
   Horse betting — 6 runners with decimal odds, animated race.
   Rig: the admin's win-chance forces your horse to win (or not).
   ============================================================ */
(function () {
'use strict';
const { $, $$, UI, Store, Rig, choice, randInt, shuffle } = window.CasinoCore;

const MIN_BET = 10;
const HORSE_NAMES = ['Blazing Bolt', 'Midnight Dash', 'Golden Gate', 'Lucky Lightning', 'Thunder Hoof', 'Silver Arrow'];
const HORSE_EMOJI = ['🐎', '🏇', '🐴', '🐎', '🏇', '🐴'];
const TRACK_LEN = 100; // percent

const state = {
  odds: [],           // [{name, emoji, color, odds, prob}]
  sel: -1,
  chipVal: 25,
  racing: false,
  race: null,         // {positions:[], winner, result}
  raceT0: 0,
  raf: 0,
  result: null,
  stake: 0
};

function makeOdds() {
  // random strengths -> normalised probs -> odds with ~10% margin
  const strengths = HORSE_NAMES.map(() => 0.6 + Math.random() * 1.6);
  const sum = strengths.reduce((a, b) => a + b, 0);
  const colors = ['#e05252', '#4aa3ff', '#3ecf8e', '#f2c14e', '#b07d2a', '#b06ff0'];
  return strengths.map((s, i) => {
    const prob = s / sum;
    return {
      name: HORSE_NAMES[i],
      emoji: HORSE_EMOJI[i],
      color: colors[i],
      prob: prob,
      odds: Math.max(1.1, Math.round((0.9 / prob) * 100) / 100)
    };
  });
}

function totalBet() { return state.chipVal || MIN_BET; }

function bet() {
  if (state.racing) return;
  if (state.sel < 0) { UI.toast('Pick a horse first.', 'err'); return; }
  const stake = state.chipVal || MIN_BET;
  if (stake < MIN_BET) { UI.toast('Minimum bet is ' + MIN_BET + '.', 'err'); return; }
  if (!Store.spend(stake)) { UI.toast('Not enough chips!', 'err'); return; }
  state.stake = stake;
  state.finishLeft = null;

  const mode = Rig.roll('horse');
  // decide finishing order
  const others = state.odds.map((h, i) => i).filter(i => i !== state.sel);
  let winner;
  if (mode === 'win') winner = state.sel;
  else if (mode === 'loss') {
    // winner among the others, weighted by their odds
    winner = weightedPick(others);
  } else {
    winner = weightedPick(state.odds.map((h, i) => i));
  }
  // order the rest by weighted random too
  const rest = shuffle(others.filter(i => i !== winner).slice());
  // sort rest by strength-ish random for a plausible order
  rest.sort((a, b) => (state.odds[b].prob + Math.random() * 0.05) - (state.odds[a].prob + Math.random() * 0.05));
  const order = [winner].concat(rest);

  // finish times: winner first, the rest staggered behind
  const tWin = 3.6 + Math.random() * 1.0;
  const times = new Array(6);
  times[winner] = tWin;
  order.slice(1).forEach((idx, k) => { times[idx] = tWin + 0.25 + k * (0.15 + Math.random() * 0.45); });

  state.race = { times: times, winner: winner, order: order };
  state.racing = true;
  state.result = null;
  state.raceT0 = performance.now();
  render();
  animateRace();
}

function weightedPick(idxs) {
  const total = idxs.reduce((a, i) => a + state.odds[i].prob, 0);
  let r = Math.random() * total;
  for (const i of idxs) { r -= state.odds[i].prob; if (r <= 0) return i; }
  return idxs[idxs.length - 1];
}

function animateRace() {
  const track = $('#hr-track');
  if (!track) return;
  const runners = $$('.hr-runner', track);
  const dur = Math.max(...state.race.times) * 1000 + 300;

  function frame(t) {
    const el = t - state.raceT0;
    let done = true;
    state.race.times.forEach((T, i) => {
      const p = Math.min(1, (el / 1000) / T);
      if (p < 1) done = false;
      // slight ease-out so horses surge at the end
      const eased = p < 1 ? Math.pow(p, 1.15) : 1;
      if (runners[i]) runners[i].style.left = (eased * (TRACK_LEN - 8)) + '%';
    });
    if (!done && el < dur + 400) {
      state.raf = requestAnimationFrame(frame);
    } else {
      finishRace();
    }
  }
  state.raf = requestAnimationFrame(frame);
}

function finishRace() {
  const w = state.race.winner;
  const won = w === state.sel;
  const h = state.odds[w];
  // freeze runners at their finish positions for the result view
  state.finishLeft = [];
  for (let i = 0; i < 6; i++) {
    const r = $('.hr-runner[data-i="' + i + '"]');
    state.finishLeft.push(r && r.style.left ? r.style.left : '92%');
  }
  let msg;
  if (won) {
    const pay = Math.round(state.stake * h.odds * 100) / 100;
    Store.earn(pay);
    Store.record('horse', true);
    msg = '🏆 ' + h.name + ' wins! You paid ' + UI.fmt(state.stake) + ' at ' + h.odds + ' — you get ' + UI.fmt(pay) + ' chips!';
    UI.toast('Won +' + UI.fmt(pay - state.stake) + ' chips!', 'ok');
  } else {
    const selPos = state.race.order.indexOf(state.sel) + 1;
    Store.record('horse', false);
    msg = '🏁 ' + h.name + ' wins. Your horse ' + state.odds[state.sel].name + ' finished ' + ordinal(selPos) + '. −' + UI.fmt(state.stake);
    UI.toast('Lost ' + UI.fmt(state.stake) + ' chips.', 'err');
  }
  state.result = msg;
  state.racing = false;
  state.race = null;
  render();
}

function ordinal(n) {
  if (n === 1) return '1st';
  if (n === 2) return '2nd';
  if (n === 3) return '3rd';
  return n + 'th';
}

function render() {
  const body = $('#body-horse');
  if (!body) return;

  const cards = state.odds.map((h, i) =>
    '<div class="hr-horse' + (state.sel === i ? ' sel' : '') + '" data-i="' + i + '">' +
    '<div class="hr-sil">' + h.emoji + '</div>' +
    '<div class="hr-name">' + h.name + '</div>' +
    '<div class="hr-odds">' + h.odds.toFixed(2) + '</div>' +
    '<div class="hr-prob">implied ' + (h.prob * 100).toFixed(0) + '%</div>' +
    '</div>').join('');

  const lanes = state.odds.map((h, i) =>
    '<div class="hr-lane">' +
    '<span class="lane-label">' + h.name + '</span>' +
    '<span class="hr-runner" data-i="' + i + '" style="left:0%">' + h.emoji + '</span>' +
    '</div>').join('');

  body.innerHTML =
    '<div class="panel"><div class="hr-bets">' + cards + '</div></div>' +
    '<div class="hr-track felt" id="hr-track" style="margin-top:16px;border-width:8px;padding:0;background:linear-gradient(180deg,#c99a5e,#a97c4e)">' +
      lanes +
      '<div class="hr-finish"></div>' +
    '</div>' +
    '<div class="panel" style="margin-top:16px">' +
      '<div class="row between">' +
        '<div id="hr-chips"></div>' +
        '<div class="row">' +
          '<button class="btn btn-gold btn-lg" id="hr-bet"' + (state.racing ? ' disabled' : '') + '>🏇 Race! (' + UI.fmt(totalBet()) + ' on ' + (state.sel >= 0 ? state.odds[state.sel].name : '—') + ')</button>' +
          '<span class="muted">Balance: ' + UI.fmt(Store.balance()) + '</span>' +
        '</div>' +
      '</div>' +
      (state.result ? UI.banner(state.result, state.result.indexOf('🏆') >= 0 ? 'win' : 'lose') : '') +
      '<p class="admin-note">Win bets only. Odds are fixed per race with a ~10% margin — long shots pay more. Minimum bet ' + MIN_BET + '.</p>' +
    '</div>';

  const bar = UI.chips([10, 25, 50, 100, 250], 25, v => { state.chipVal = v; });
  state.chipVal = bar.get();
  $('#hr-chips').appendChild(bar.root);

  $$('.hr-horse', body).forEach(c => c.addEventListener('click', () => {
    if (state.racing) return;
    state.sel = +c.dataset.i;
    render();
  }));
  $('#hr-bet').addEventListener('click', bet);

  // restore positions if a race is mid-flight after re-render
  if (state.racing && state.race) {
    const now = performance.now();
    state.race.times.forEach((T, i) => {
      const p = Math.min(1, ((now - state.raceT0) / 1000) / T);
      const r = $('.hr-runner[data-i="' + i + '"]');
      if (r) r.style.left = (Math.pow(p, 1.15) * (TRACK_LEN - 8)) + '%';
    });
  } else if (state.finishLeft && !state.racing) {
    state.finishLeft.forEach((left, i) => {
      const r = $('.hr-runner[data-i="' + i + '"]');
      if (r) r.style.left = left;
    });
  }
}

Games.horse = {
  id: 'horse',
  meta: { name: 'Horse Betting', icon: '🏇', desc: 'Six runners, fixed decimal odds, one animated race. Pick your winner.' },
  howto:
    '<h4>Objective</h4><p>Pick the horse you think will win the race and back it with chips.</p>' +
    '<h4>How to play</h4><ol><li>Choose a chip size.</li><li>Click a horse to select it — the card shows its <strong>decimal odds</strong> (e.g. 4.50) and its implied chance.</li><li>Press <span class="kbd">Race!</span> and watch the run. A win pays <span class="kbd">stake × odds</span>.</li></ol>' +
    '<h4>Odds example</h4><p>Back a horse at 4.50 with 100 chips and it wins → you receive <strong>450 chips</strong> (350 profit).</p>' +
    '<h4>Notes</h4><ul><li>Odds are set fresh each race; favourites pay less, long shots pay more.</li><li>The implied chances include a ~10% margin for the house.</li><li>Only win bets are offered.</li></ul>' +
    '<p class="muted">Minimum bet: ' + MIN_BET + ' chips.</p>',
  init() {
    state.odds = makeOdds();
    state.sel = -1; state.racing = false; state.result = null; state.chipVal = 25;
    state.finishLeft = null;
  },
  enter() { render(); },
  leave() {
    if (state.raf) cancelAnimationFrame(state.raf);
    state.raf = 0;
    if (state.racing) {
      // race interrupted — settle instantly at current standings
      state.racing = false;
      if (state.race) finishRace();
    }
  }
};

})();
