/* ============================================================
   Ride the Bus — climb from the back of the bus to the driver's
   seat by guessing the next card. Colour / higher-lower advance
   1 stop, a suit guess advances 2. Wrong guess = you lose the
   stake; cash out any time after your first correct guess.
   Rig: each flip is forced to be correct (or wrong).
   ============================================================ */
(function () {
'use strict';
const { $, UI, Store, Rig, Cards, choice } = window.CasinoCore;

const MIN_BET = 10;
const STOPS = [
  { id: 0, name: 'Back of bus' },
  { id: 1, name: 'Middle' },
  { id: 2, name: 'Front' },
  { id: 3, name: 'Driver\'s seat' }
];
const GUESS_MULT = { color: 1.25, higher: 1.4, lower: 1.4, suit: 2.0 };

const state = {
  phase: 'bet',       // bet | ride | over
  chipVal: 25,
  stake: 0,
  deck: [],
  card: null,
  stage: 0,
  mult: 1,
  guesses: 0,
  busy: false,
  message: ''
};

function freshDeck() { return Cards.shuffle(Cards.makeDeck(1)); }
function drawCard() {
  if (!state.deck.length) state.deck = freshDeck();
  return state.deck.pop();
}

function startRide() {
  const stake = state.chipVal || MIN_BET;
  if (stake < MIN_BET) { UI.toast('Minimum bet is ' + MIN_BET + '.', 'err'); return; }
  if (!Store.spend(stake)) { UI.toast('Not enough chips!', 'err'); return; }
  state.stake = stake;
  state.phase = 'ride';
  state.stage = 0;
  state.mult = 1;
  state.guesses = 0;
  state.busy = false;
  state.overResult = null;
  state.message = 'Ride started — make your first guess!';
  state.deck = freshDeck();
  state.card = drawCard();
  render();
}

/* pick a card from the deck satisfying (or defeating) the guess,
   returns {card, result:'win'|'lose'|'push'} */
function forceCard(kind, val) {
  const deck = state.deck;
  const rank = state.card ? state.card.r : 0;
  let pool, opp;
  if (kind === 'higher') {
    pool = deck.filter(c => c.r > rank);
    opp = deck.filter(c => c.r <= rank); // includes equal => push fallback uses equal separately
  } else if (kind === 'lower') {
    pool = deck.filter(c => c.r < rank);
    opp = deck.filter(c => c.r >= rank);
  } else if (kind === 'red') {
    pool = deck.filter(c => Cards.isRed(c.s));
    opp = deck.filter(c => !Cards.isRed(c.s));
  } else if (kind === 'black') {
    pool = deck.filter(c => !Cards.isRed(c.s));
    opp = deck.filter(c => Cards.isRed(c.s));
  } else if (kind === 'suit') {
    pool = deck.filter(c => c.s === val);
    opp = deck.filter(c => c.s !== val);
  }
  return { pool: pool, opp: opp };
}

function takeFromPool(pool) {
  if (!pool || !pool.length) return null;
  const c = choice(pool);
  const i = state.deck.indexOf(c);
  if (i >= 0) state.deck.splice(i, 1);
  return c;
}

function resolveGuess(kind, val) {
  if (state.busy || state.phase !== 'ride') return;
  state.busy = true;

  const mode = Rig.roll('bus');
  const f = forceCard(kind, val);
  let next, result;

  const evalCard = (c) => {
    if (kind === 'higher') return c.r > state.card.r ? 'win' : c.r === state.card.r ? 'push' : 'lose';
    if (kind === 'lower') return c.r < state.card.r ? 'win' : c.r === state.card.r ? 'push' : 'lose';
    if (kind === 'red') return Cards.isRed(c.s) ? 'win' : 'lose';
    if (kind === 'black') return !Cards.isRed(c.s) ? 'win' : 'lose';
    if (kind === 'suit') return c.s === val ? 'win' : 'lose';
    return 'lose';
  };

  if (mode === 'win') {
    next = takeFromPool(f.pool);
    if (next) result = evalCard(next);
  } else if (mode === 'loss') {
    // strictly wrong card (equal rank on H/L counts as a push, so exclude equals from loss pool)
    let lossPool = f.opp;
    if (kind === 'higher') lossPool = f.opp.filter(c => c.r < state.card.r);
    if (kind === 'lower') lossPool = f.opp.filter(c => c.r > state.card.r);
    next = takeFromPool(lossPool);
    if (next) result = evalCard(next);
    if (!next) { // no losing card exists (e.g. 2 vs "higher") -> push
      const eq = takeFromPool(state.deck.filter(c => c.r === state.card.r));
      if (eq) { next = eq; result = 'push'; }
    }
  }
  if (!next) {
    // natural draw
    next = drawCard();
    result = evalCard(next);
  }
  const prev = state.card;
  state.card = next;

  if (result === 'win') {
    state.mult = Math.round(state.mult * GUESS_MULT[kind === 'suit' ? 'suit' : (kind === 'red' || kind === 'black') ? 'color' : 'higher'] * 100) / 100;
    state.guesses++;
    state.stage = Math.min(3, state.stage + (kind === 'suit' ? 2 : 1));
    state.message = '✅ Correct! ' + Cards.label(prev.r) + SUIT(prev) + ' → ' + Cards.label(next.r) + SUIT(next);
    if (state.stage >= 3) {
      // reached the driver's seat — collect automatically
      cashOut(true);
      return;
    }
    state.busy = false;
    render();
  } else if (result === 'push') {
    state.message = '↩ Same rank — push, guess again for free.';
    state.busy = false;
    render();
  } else {
    state.phase = 'over';
    state.overResult = 'lose';
    state.busy = false;
    Store.record('bus', false);
    state.message = '❌ Wrong! ' + Cards.label(prev.r) + SUIT(prev) + ' → ' + Cards.label(next.r) + SUIT(next) + ' — you lose ' + UI.fmt(state.stake) + '.';
    UI.toast('Busted! −' + UI.fmt(state.stake), 'err');
    render();
  }
}

const SUIT_CHARS = { S: '♠', H: '♥', D: '♦', C: '♣' };
function SUIT(c) { return c ? (SUIT_CHARS[c.s] || '') : ''; }

function cashOut(auto) {
  if (state.phase !== 'ride' || state.guesses === 0) {
    if (state.phase === 'ride') UI.toast('Make at least one correct guess before cashing out.', 'err');
    return;
  }
  const pay = Math.round(state.stake * state.mult * 100) / 100;
  Store.earn(pay);
  Store.record('bus', true);
  state.phase = 'over';
  state.overResult = 'win';
  state.busy = false;
  state.message = (auto ? '🚌 You made it to the driver\'s seat! ' : '💰 Cashed out! ') +
    UI.fmt(state.stake) + ' × ' + state.mult + ' = ' + UI.fmt(pay) + ' chips.';
  UI.toast('+' + UI.fmt(pay - state.stake) + ' chips!', 'ok');
  render();
}

function render() {
  const body = $('#body-bus');
  if (!body) return;
  const phase = state.phase;

  const stops = STOPS.map((s, i) => {
    let cls = '';
    if (i < state.stage) cls = 'done';
    else if (i === state.stage) cls = 'cur';
    return '<div class="bus-stop ' + cls + '">' + (i === 3 ? '🚌 ' : '') + s.name + '</div>';
  }).join('<span class="bus-arrow">›</span>');

  const cardHtml = state.card
    ? Cards.html(state.card, { cls: 'lg' })
    : '<div class="pcard face-down lg"><div class="pc-back"></div></div>';

  const canCash = phase === 'ride' && state.guesses > 0 && !state.busy;

  let guessesHtml = '';
  if (phase === 'ride' && !state.busy) {
    guessesHtml =
      '<div class="bus-guesses">' +
      '<button class="btn btn-blue" data-g="higher">⬆ Higher</button>' +
      '<button class="btn btn-blue" data-g="lower">⬇ Lower</button>' +
      '<button class="btn btn-red" data-g="red">♥ Red</button>' +
      '<button class="btn btn-ghost" data-g="black">♠ Black</button>' +
      '<button class="btn btn-gold suit-btn red-s" data-g="suit" data-s="H">♥ Suit</button>' +
      '<button class="btn btn-gold suit-btn black-s" data-g="suit" data-s="S">♠ Suit</button>' +
      '<button class="btn btn-gold suit-btn red-s" data-g="suit" data-s="D">♦ Suit</button>' +
      '<button class="btn btn-gold suit-btn black-s" data-g="suit" data-s="C">♣ Suit</button>' +
      '</div>';
  }

  body.innerHTML =
    '<div class="bus-wrap">' +
      '<div class="bus-stops">' + stops + '</div>' +
      '<div class="bus-stage">' +
        '<div>' + cardHtml + '</div>' +
        '<div class="bus-multi"><div class="m-lbl">MULTIPLIER</div><div class="m-val">×' + state.mult.toFixed(2) + '</div>' +
        '<div class="m-lbl" style="margin-top:6px">STAKE ' + UI.fmt(state.stake) + (canCash ? ' · CASH ' + UI.fmt(Math.round(state.stake * state.mult * 100) / 100) : '') + '</div></div>' +
      '</div>' +
      '<div class="bus-msg">' + (phase !== 'over' ? (state.message || '') : '') + '</div>' +
      (phase === 'over' ? UI.banner(state.message || '', state.overResult || '') : '') +
      guessesHtml +
      '<div class="row center">' +
        (phase === 'bet' ? '<button class="btn btn-gold btn-lg" id="bus-start">🚌 Start ride (' + UI.fmt(state.chipVal || MIN_BET) + ')</button>' : '') +
        (phase === 'ride' && canCash ? '<button class="btn btn-green" id="bus-cash">💰 Cash out ' + UI.fmt(Math.round(state.stake * state.mult * 100) / 100) + '</button>' : '') +
        (phase === 'over' ? '<button class="btn btn-gold btn-lg" id="bus-start">ride again</button>' : '') +
        '<span class="muted">Balance: ' + UI.fmt(Store.balance()) + '</span>' +
      '</div>' +
      '<div class="panel">' +
        '<div id="bus-chips" class="row center"></div>' +
        '<p class="admin-note">Goal: reach the driver\'s seat (4 stops). Correct <strong>colour</strong> or <strong>higher/lower</strong> = 1 stop and ×1.25 / ×1.40. ' +
        'Correct <strong>suit</strong> = 2 stops and ×2.00. Wrong guess ends the ride and you lose the stake — cash out before that! ' +
        'Aces are high; equal ranks on higher/lower are a free push.</p>' +
      '</div>' +
    '</div>';

  const bar = UI.chips([10, 25, 50, 100, 250], 25, v => { state.chipVal = v; const b = $('#bus-start'); if (b && phase !== 'ride') b.textContent = '🚌 Start ride (' + UI.fmt(v) + ')'; });
  state.chipVal = bar.get();
  $('#bus-chips').appendChild(bar.root);

  const bind = (id, fn) => { const b = $(id); if (b) b.addEventListener('click', fn); };
  bind('#bus-start', startRide);
  bind('#bus-cash', () => cashOut(false));
  body.querySelectorAll('[data-g]').forEach(btn => btn.addEventListener('click', () => {
    resolveGuess(btn.dataset.g, btn.dataset.s);
  }));
}

Games.bus = {
  id: 'bus',
  meta: { name: 'Ride the Bus', icon: '🚌', desc: 'Guess the next card: colour, higher/lower or suit. Reach the driver\'s seat — or bail out with your multiplier.' },
  howto:
    '<h4>Objective</h4><p>Climb from the <strong>back of the bus</strong> to the <strong>driver\'s seat</strong> (4 stops) by guessing the next card. Every correct guess grows your multiplier; one wrong guess and the ride is over — you lose your stake.</p>' +
    '<h4>Guesses</h4><table><tr><th>Guess</th><th>Chance</th><th>On win</th></tr>' +
    '<tr><td>Red / Black</td><td>~50%</td><td>+1 stop, ×1.25</td></tr>' +
    '<tr><td>Higher / Lower</td><td>~50%</td><td>+1 stop, ×1.40</td></tr>' +
    '<tr><td>Exact suit (♥ ♦ ♠ ♣)</td><td>~25%</td><td>+2 stops, ×2.00</td></tr></table>' +
    '<h4>Rules</h4><ul>' +
    '<li>Aces are high (A &gt; K &gt; … &gt; 2).</li>' +
    '<li>If higher/lower reveals the <em>same rank</em>, it\'s a push — you guess again for free.</li>' +
    '<li>After your first correct guess you can <strong>cash out</strong> at any time: you receive stake × multiplier.</li>' +
    '<li>Reaching the driver\'s seat collects automatically.</li>' +
    '<li>The card deck reshuffles when it runs out.</li></ul>' +
    '<h4>Strategy</h4><p>Suit guesses double your multiplier but fail 3 times out of 4 — cash out early and often, or push your luck to the front.</p>' +
    '<p class="muted">Minimum bet: ' + MIN_BET + ' chips.</p>',
  init() {
    state.phase = 'bet'; state.stake = 0; state.stage = 0; state.mult = 1;
    state.guesses = 0; state.card = null; state.deck = freshDeck();
    state.message = ''; state.busy = false; state.chipVal = 25;
  },
  enter() { render(); },
  leave() { /* nothing pending: stake is committed at ride start */ }
};

})();
