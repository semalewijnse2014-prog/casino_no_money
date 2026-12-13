/* ============================================================
   Blackjack — player vs dealer, with 2 CPU players at the table.
   6-deck shoe, dealer stands on all 17s, blackjack pays 3:2,
   double on first two cards, one split allowed.
   Rig: shoe is stacked so the round resolves as the admin asked.
   ============================================================ */
(function () {
'use strict';
const { $, $$, el, UI, Store, Rig, Cards, choice, randInt } = window.CasinoCore;

const MIN_BET = 10;
const CPUS = [
  { name: 'CPU · Vera', stack: 500 },
  { name: 'CPU · Otto', stack: 500 }
];

const state = {
  phase: 'bet',            // bet | play | over
  bet: 0,
  hands: [],               // [{cards, bet, done, natural, bust, split, result:'win'|'lose'|'push'}]
  active: 0,
  dealer: [],
  shoeMode: 'natural',
  queue: [],               // rigged forced cards
  shoe: null,
  cpu: [],                 // [{name, stack, bet, cards, result}]
  busy: false,
  message: ''
};

function freshShoe() { return { cards: Cards.shuffle(Cards.makeDeck(6)), i: 0 }; }

function nextCard() {
  if (state.shoeMode !== 'natural') {
    if (state.queue.length) return state.queue.shift();
    // infinite filler bag matching the rig
    const ranks = state.shoeMode === 'win' ? [2, 3, 4, 5, 6] : [10, 11, 12, 13];
    return { r: choice(ranks), s: choice(['S', 'H', 'D', 'C']) };
  }
  if (!state.shoe || state.shoe.i >= state.shoe.cards.length) state.shoe = freshShoe();
  if (state.shoe.cards.length - state.shoe.i < 52) state.shoe = freshShoe();
  return state.shoe.cards[state.shoe.i++];
}

function buildRig(mode) {
  state.shoeMode = mode;
  if (mode === 'win') {
    // player A+9 (soft 20), dealer 10 up + 7 hole (17)
    state.queue = [{ r: 14, s: 'S' }, { r: 10, s: 'C' }, { r: 9, s: 'D' }, { r: 7, s: 'H' }];
  } else if (mode === 'loss') {
    // player 10+6 (16), dealer 10 up + 10 hole (20)
    state.queue = [{ r: 10, s: 'S' }, { r: 10, s: 'C' }, { r: 6, s: 'D' }, { r: 10, s: 'H' }];
  } else {
    state.queue = [];
  }
}

function handVal(h) { return Cards.bjValue(h); }

function cpuPlay(c) {
  // basic: hit to 17, no double/split
  let v = handVal(c.cards);
  while (v.total < 17) { c.cards.push(nextCard()); v = handVal(c.cards); }
  c.result = v.total > 21 ? 'bust' : 'ok';
}

function startRound() {
  if (state.busy) return;
  const bet = state.chipVal || MIN_BET;
  if (bet < MIN_BET) { UI.toast('Minimum bet is ' + MIN_BET + '.', 'err'); return; }
  if (!Store.spend(bet)) { UI.toast('Not enough chips!', 'err'); return; }

  state.busy = true;
  state.phase = 'play';
  state.bet = bet;
  state.message = '';
  state.hands = [{ cards: [], bet: bet, done: false, natural: false, split: false }];
  state.active = 0;
  state.dealer = [];

  // CPUs buy back in if broke
  CPUS.forEach(c => { if (c.stack < MIN_BET) c.stack = 500; });
  state.cpu = CPUS.map(c => {
    const b = Math.min(c.stack, randInt(1, 5) * 10);
    c.stack -= b;
    return { name: c.name, ref: c, bet: b, cards: [], result: null };
  });

  const mode = Rig.roll('blackjack');
  buildRig(mode === 'natural' ? 'natural' : mode);

  // deal: player, dealer up, player, dealer hole (rigged queue order),
  // CPUs draw from the shared shoe/bag
  const h0 = state.hands[0];
  h0.cards.push(nextCard());
  state.dealer.push(nextCard());
  h0.cards.push(nextCard());
  state.dealer.push(nextCard());
  state.cpu.forEach(c => { c.cards.push(nextCard()); c.cards.push(nextCard()); });

  h0.natural = Cards.isBlackjack(h0.cards);
  const dealerBJ = Cards.isBlackjack(state.dealer);

  // CPUs play instantly
  state.cpu.forEach(cpuPlay);

  if (dealerBJ || h0.natural) {
    state.phase = 'over';
    state.busy = false;
    settle();
    render();
    return;
  }
  state.busy = false;
  render();
}

function playerAction(act) {
  if (state.phase !== 'play' || state.busy) return;
  const h = state.hands[state.active];
  if (!h) return;

  if (act === 'hit') {
    h.cards.push(nextCard());
    const v = handVal(h.cards);
    if (v.total > 21) { h.done = true; h.bust = true; advance(); }
    else if (v.total === 21) { h.done = true; advance(); }
    render();
    return;
  }
  if (act === 'stand') { h.done = true; advance(); render(); return; }
  if (act === 'double') {
    if (h.cards.length !== 2 || h.split) { return; }
    if (!Store.spend(h.bet)) { UI.toast('Not enough chips to double!', 'err'); return; }
    h.bet *= 2;
    h.cards.push(nextCard());
    h.done = true;
    const v = handVal(h.cards);
    if (v.total > 21) h.bust = true;
    advance(); render(); return;
  }
  if (act === 'split') {
    if (h.cards.length !== 2 || h.split) return;
    if (h.cards[0].r !== h.cards[1].r) return;
    if (!Store.spend(h.bet)) { UI.toast('Not enough chips to split!', 'err'); return; }
    const second = { cards: [h.cards.pop()], bet: h.bet, done: false, natural: false, split: true };
    h.split = true;
    h.cards.push(nextCard());
    second.cards.push(nextCard());
    state.hands.push(second);
    if (handVal(h.cards).total === 21) { h.done = true; advance(); }
    render();
    return;
  }
}

function advance() {
  // move to next unfinished hand
  while (state.active < state.hands.length && state.hands[state.active].done) state.active++;
  if (state.active >= state.hands.length) {
    dealerTurn();
  }
}

function dealerTurn() {
  const anyAlive = state.hands.some(h => !h.bust);
  if (anyAlive) {
    let v = handVal(state.dealer);
    while (v.total < 17) {
      state.dealer.push(nextCard());
      v = handVal(state.dealer);
    }
  }
  state.phase = 'over';
  settle();
}

function settle() {
  const dv = handVal(state.dealer);
  const dealerBJ = state.dealer.length === 2 && dv.total === 21;
  let staked = 0, returned = 0;
  state.hands.forEach(h => {
    staked += h.bet;
    const hv = handVal(h.cards);
    if (h.bust) h.result = 'lose';
    else if (dealerBJ) h.result = (h.natural && hv.total === 21) ? 'push' : 'lose';
    else if (h.natural && hv.total === 21) h.result = 'win';
    else if (dv.total > 21 || hv.total > dv.total) h.result = 'win';
    else if (hv.total === dv.total) h.result = 'push';
    else h.result = 'lose';
    if (h.result === 'win') returned += h.bet + (h.natural ? Math.floor(h.bet * 1.5) : h.bet);
    else if (h.result === 'push') returned += h.bet;
  });
  // CPUs
  state.cpu.forEach(c => {
    const cv = handVal(c.cards);
    let win = false;
    if (cv.total <= 21 && (dv.total > 21 || cv.total > dv.total)) win = true;
    if (cv.total === dv.total && cv.total <= 21) win = true; // push counts as holding for them
    if (dealerBJ && !Cards.isBlackjack(c.cards)) win = false;
    if (win && cv.total !== dv.total) { c.ref.stack += c.bet * 2; c.won = true; }
    else if (cv.total === dv.total) { c.ref.stack += c.bet; c.won = false; }
    else c.won = false;
  });
  if (returned > 0) Store.earn(returned);
  const net = returned - staked;
  const g = Games.blackjack;
  Store.record(g.id, net > 0);
  state.message = net > 0
    ? 'You won +' + UI.fmt(net) + ' chips!'
    : net === 0 ? 'Push — bet returned.' : 'You lost ' + UI.fmt(-net) + ' chips.';
  state.busy = false;
}

function render() {
  const body = $('#body-blackjack');
  if (!body) return;
  const phase = state.phase;
  const dealerShowAll = phase === 'over';

  function totalOf(cards, hidden) {
    if (!cards.length) return '';
    if (hidden) {
      const v = handVal([cards[0]]);
      return v.total + '+';
    }
    const v = handVal(cards);
    return v.total + (v.soft ? ' (soft)' : '');
  }

  const dealerHtml =
    '<div class="bj-zone"><h4>DEALER</h4><div class="bj-cards">' +
    state.dealer.map((c, i) => Cards.html(c, { down: (i === 1 && !dealerShowAll) })).join('') +
    '</div><div class="bj-total">' + (state.dealer.length ? totalOf(state.dealer, !dealerShowAll) : '—') + '</div></div>';

  const cpuHtml = state.cpu.map(c =>
    '<div class="bj-seat"><div class="seat-name">' + c.name + ' · ' + UI.fmt(c.ref.stack) + '</div>' +
    '<div class="seat-cards">' + c.cards.map(x => Cards.html(x)).join('') + '</div>' +
    '<div class="seat-meta">Bet ' + UI.fmt(c.bet) + (c.result ? ' · ' + (c.won ? 'wins' : 'holds') : '') +
    (phase === 'over' ? ' · ' + totalOf(c.cards, false) : '') + '</div></div>'
  ).join('');

  const playerHtml = state.hands.map((h, i) => {
    const v = handVal(h.cards);
    const active = phase === 'play' && i === state.active;
    let res = '';
    if (phase === 'over' && h.result) {
      res = h.result === 'win' ? '✅ WIN' : h.result === 'push' ? '↩ PUSH' : '❌ LOSE';
    }
    return '<div class="bj-seat' + (active ? ' player' : '') + '">' +
      '<div class="seat-name">YOU' + (state.hands.length > 1 ? ' — hand ' + (i + 1) : '') +
      ' · bet ' + UI.fmt(h.bet) + '</div>' +
      '<div class="seat-cards">' + h.cards.map(x => Cards.html(x)).join('') + '</div>' +
      '<div class="seat-meta">' + (h.cards.length ? v.total + (v.soft ? ' soft' : '') + (h.bust ? ' — BUST' : '') : '—') +
      (res ? ' · <strong>' + res + '</strong>' : '') + '</div></div>';
  }).join('');

  const h = state.hands[state.active];
  const canDouble = phase === 'play' && h && h.cards.length === 2 && !h.split;
  const canSplit = phase === 'play' && h && h.cards.length === 2 && !h.split && h.cards[0].r === h.cards[1].r;

  body.innerHTML =
    '<div class="felt"><div class="bj-table">' +
      dealerHtml +
      '<div class="bj-seats">' + cpuHtml + '</div>' +
      '<div class="bj-seats">' + playerHtml + '</div>' +
      (state.message ? UI.banner(state.message,
        state.message.indexOf('won') >= 0 ? 'win' : state.message.indexOf('lost') >= 0 ? 'lose' : 'push') : '') +
    '</div></div>' +
    '<div class="panel" style="margin-top:16px">' +
      (phase === 'bet'
        ? '<div class="row between"><div><span class="muted">Place your bet</span><div id="bj-chips" style="margin-top:8px"></div></div>' +
          '<button class="btn btn-gold btn-lg" id="bj-deal">🃏 Deal (' + UI.fmt(state.chipVal || MIN_BET) + ')</button></div>'
        : '<div class="bj-actions">' +
          '<button class="btn btn-green" id="bj-hit"' + (phase !== 'play' ? ' disabled' : '') + '>Hit</button>' +
          '<button class="btn btn-blue" id="bj-stand"' + (phase !== 'play' ? ' disabled' : '') + '>Stand</button>' +
          '<button class="btn btn-gold" id="bj-double"' + ((canDouble && !state.busy) ? '' : ' disabled') + '>Double</button>' +
          '<button class="btn btn-gold" id="bj-split"' + ((canSplit && !state.busy) ? '' : ' disabled') + '>Split</button>' +
          '<span class="muted" style="align-self:center">Balance: ' + UI.fmt(Store.balance()) + '</span>' +
          '</div>' +
          (phase === 'over' ? '<div class="row center" style="margin-top:12px"><button class="btn btn-gold" id="bj-again">Play again</button></div>' : '')) +
      '<p class="admin-note">Blackjack pays 3:2 · dealer stands on all 17s · 6-deck shoe · double on first two cards · one split per round. Minimum bet ' + MIN_BET + '.</p>' +
    '</div>';

  if (phase === 'bet') {
    const bar = UI.chips([10, 25, 50, 100, 250], 10, v => { state.chipVal = v; const b = $('#bj-deal'); if (b) b.textContent = '🃏 Deal (' + UI.fmt(v) + ')'; });
    state.chipVal = bar.get();
    $('#bj-chips').appendChild(bar.root);
    $('#bj-deal').addEventListener('click', startRound);
  } else {
    const bind = (id, fn) => { const b = $(id); if (b) b.addEventListener('click', fn); };
    bind('#bj-hit', () => playerAction('hit'));
    bind('#bj-stand', () => playerAction('stand'));
    bind('#bj-double', () => playerAction('double'));
    bind('#bj-split', () => playerAction('split'));
    bind('#bj-again', () => { state.phase = 'bet'; state.hands = []; state.dealer = []; state.cpu = []; state.message = ''; render(); });
  }
}

Games.blackjack = {
  id: 'blackjack',
  meta: { name: 'Blackjack', icon: '🂡', desc: 'Beat the dealer to 21 without going bust. Two CPU players share the shoe.' },
  howto:
    '<h4>Objective</h4><p>Get closer to 21 than the dealer — without going over. Face cards are 10, aces are 1 or 11.</p>' +
    '<h4>Actions</h4><ul>' +
    '<li><strong>Hit</strong> — take another card.</li>' +
    '<li><strong>Stand</strong> — keep your total.</li>' +
    '<li><strong>Double</strong> — double your bet, get exactly one more card (first two cards only).</li>' +
    '<li><strong>Split</strong> — if your first two cards are a pair, split them into two hands (one split per round, each hand gets its own bet).</li></ul>' +
    '<h4>Dealer rules</h4><p>The dealer must hit on 16 or less and stands on all 17s. A natural blackjack (ace + 10 on the deal) pays <strong>3:2</strong>. If both you and the dealer have blackjack, it\'s a push.</p>' +
    '<h4>CPU players</h4><p>Two CPU players sit at the table, bet their own chips and play basic strategy (hit until 17). They don\'t affect your result — they just share the shoe.</p>' +
    '<h4>How to play</h4><ol><li>Pick a chip size and press <span class="kbd">Deal</span>.</li><li>Use Hit / Stand / Double / Split.</li><li>The dealer plays last and the hands are settled.</li></ol>' +
    '<p class="muted">Minimum bet: ' + MIN_BET + ' chips.</p>',
  init() {
    state.phase = 'bet'; state.bet = 0; state.hands = []; state.dealer = [];
    state.cpu = []; state.shoeMode = 'natural'; state.queue = []; state.shoe = freshShoe();
    state.message = ''; state.busy = false; state.chipVal = 10;
  },
  enter() { render(); },
  leave() {
    // refund the current stake if the player walks away before the round resolves
    if (state.phase === 'bet' && state.bet > 0) { Store.earn(state.bet); state.bet = 0; }
  }
};

})();
