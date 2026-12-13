/* ============================================================
   5 Card Draw — heads-up versus one CPU opponent.
   Ante each round, one bet per round (no re-raises), draw
   phase, second betting round, showdown.
   Rig: hands are dealt (and CPU redraws attempted) so the
   showdown lands the way the admin asked.
   ============================================================ */
(function () {
'use strict';
const { $, UI, Store, Rig, Cards, choice, randInt, shuffle } = window.CasinoCore;

const ANTE = 10;
const BET_SIZES = [10, 25, 50];
const CAP = 200;          // max contribution per player per hand
const CPU_NAME = 'CPU · Big Mike';

const state = {
  phase: 'idle',          // idle | action1 | draw | action2 | over
  deck: [],
  me: { cards: [], in: 0, folded: false },
  cpu: { cards: [], in: 0, folded: false },
  pot: 0,
  betToCall: 0,
  lastAction: '',
  message: '',
  busy: false,
  mode: 'natural',
  marked: new Set(),
  revealCpu: false
};

function freshDeck() { return shuffle(Cards.makeDeck(1)); }

function strength(hand) {
  const e = Cards.eval5(hand);
  // rough 0..1 evaluation for CPU decisions
  const base = [0.12, 0.3, 0.45, 0.58, 0.68, 0.78, 0.87, 0.95, 1.0][e.cat];
  return Math.min(1, base + (e.tb[0] || 2) / 14 * 0.08);
}

/* re-deal both hands until the desired player wins at showdown */
function dealForced(mode) {
  for (let i = 0; i < 300; i++) {
    state.deck = freshDeck();
    const p = [state.deck.pop(), state.deck.pop(), state.deck.pop(), state.deck.pop(), state.deck.pop()];
    const c = [state.deck.pop(), state.deck.pop(), state.deck.pop(), state.deck.pop(), state.deck.pop()];
    const pe = Cards.eval5(p), ce = Cards.eval5(c);
    const cmp = Cards.cmp5(pe, ce);
    if (mode === 'win' && cmp > 0) { state.me.cards = p; state.cpu.cards = c; return; }
    if (mode === 'loss' && cmp < 0) { state.me.cards = p; state.cpu.cards = c; return; }
  }
  state.deck = freshDeck();
  const p = [], c = [];
  for (let k = 0; k < 5; k++) p.push(state.deck.pop());
  for (let k = 0; k < 5; k++) c.push(state.deck.pop());
  state.me.cards = p; state.cpu.cards = c;
}

function dealHands(mode) {
  state.mode = mode;
  if (mode === 'natural') {
    state.deck = freshDeck();
    state.me.cards = []; state.cpu.cards = [];
    for (let k = 0; k < 5; k++) state.me.cards.push(state.deck.pop());
    for (let k = 0; k < 5; k++) state.cpu.cards.push(state.deck.pop());
  } else {
    dealForced(mode);
    state.me.cards = state.me.cards || [];
    state.cpu.cards = state.cpu.cards || [];
  }
  // dealForced sets cards directly; make sure they are assigned
  if (!state.me.cards.length) {
    state.deck = freshDeck();
    for (let k = 0; k < 5; k++) state.me.cards.push(state.deck.pop());
    for (let k = 0; k < 5; k++) state.cpu.cards.push(state.deck.pop());
  }
}

function commit(who, amt) {
  amt = Math.min(amt, CAP - who.in);
  who.in += amt;
  state.pot += amt;
  return amt;
}

function startHand() {
  if (state.busy) return;
  if (Store.balance() < ANTE) { UI.toast('You need at least ' + ANTE + ' chips for the ante.', 'err'); return; }
  Store.spend(ANTE);
  state.busy = true;
  state.phase = 'action1';
  state.pot = 0;
  state.me = { cards: [], in: 0, folded: false };
  state.cpu = { cards: [], in: 0, folded: false };
  state.marked = new Set();
  state.revealCpu = false;
  state.message = '';
  state.betToCall = 0;
  commit(state.me, ANTE);
  commit(state.cpu, ANTE);

  const mode = Rig.roll('fivedraw');
  dealHands(mode === 'natural' ? 'natural' : mode);
  state.busy = false;
  state.lastAction = 'Ante ' + ANTE + ' each. Your move.';
  render();
}

/* --- betting: one bet per round; opponent may call or fold --- */
function playerBet(size) {
  if (state.phase !== 'action1' && state.phase !== 'action2') return;
  if (state.betToCall > 0) return;
  const room = CAP - state.me.in;
  size = Math.min(size, room, Store.balance());
  if (size < 1) { UI.toast('Cannot bet more (cap ' + CAP + ' per hand).', 'err'); return; }
  if (!Store.spend(size)) { UI.toast('Not enough chips!', 'err'); return; }
  commit(state.me, size);
  state.betToCall = size;
  state.lastAction = 'You bet ' + UI.fmt(size) + '.';
  cpuRespond();
}

function playerCall() {
  if (state.betToCall <= 0) return;
  const size = Math.min(state.betToCall, CAP - state.me.in, Store.balance());
  if (size < state.betToCall && Store.balance() < state.betToCall) {
    // all-in for less
    const all = Store.balance();
    if (all > 0) { Store.spend(all); commit(state.me, all); }
    state.lastAction = 'You call all-in with ' + UI.fmt(state.me.in) + '.';
  } else {
    Store.spend(size);
    commit(state.me, size);
    state.lastAction = 'You call ' + UI.fmt(size) + '.';
  }
  state.betToCall = 0;
  afterRound();
}

function playerCheck() {
  if (state.betToCall > 0) return;
  state.lastAction = 'You check.';
  cpuMaybeBet();
}

function playerFold() {
  state.me.folded = true;
  state.lastAction = 'You fold.';
  state.phase = 'over';
  state.revealCpu = true;
  Store.record('fivedraw', false);
  state.busy = false;
  // Mike collects the pot (his stack is fictional — the pot simply vanishes)
  state.message = 'You folded. ' + CPU_NAME + ' takes the pot.';
  state.pot = 0;
  render();
}

function cpuStrength() { return strength(state.cpu.cards); }

function cpuRespond() {
  // facing a bet: fold weak, call medium, raise strong (raise = call, no re-raise allowed)
  const s = cpuStrength();
  const callSize = Math.min(state.betToCall, CAP - state.cpu.in);
  if (callSize <= 0) { state.lastAction += ' CPU is capped — checks.'; afterRound(); return; }
  const foldThresh = state.betToCall >= 50 ? 0.42 : state.betToCall >= 25 ? 0.3 : 0.2;
  // in rigged-loss mode Mike never folds — his hand is guaranteed better, so
  // he always calls it down to the showdown
  if (s < foldThresh && state.mode !== 'loss') {
    state.cpu.folded = true;
    state.phase = 'over';
    state.revealCpu = true;
    Store.earn(state.pot);
    Store.record('fivedraw', true);
    state.message = CPU_NAME + ' folds. You win ' + UI.fmt(state.pot) + '!';
    UI.toast('You win ' + UI.fmt(state.pot) + ' chips!', 'ok');
    state.pot = 0;
    render();
    return;
  }
  commit(state.cpu, callSize);
  state.lastAction += ' ' + CPU_NAME + ' calls ' + UI.fmt(callSize) + '.';
  state.betToCall = 0;
  afterRound();
}

function cpuMaybeBet() {
  const s = cpuStrength();
  if (state.cpu.in >= CAP) { state.lastAction += ' CPU checks.'; afterRound(); return; }
  if (s > 0.55 && Math.random() < 0.75) {
    const size = Math.min(choice(BET_SIZES), CAP - state.cpu.in);
    if (size > 0) {
      commit(state.cpu, size);
      state.betToCall = size;
      state.lastAction += ' ' + CPU_NAME + ' bets ' + UI.fmt(size) + '.';
      render(); // player must now call/fold
      return;
    }
  }
  state.lastAction += ' CPU checks.';
  afterRound();
}

function afterRound() {
  if (state.phase === 'action1') {
    state.phase = 'draw';
    state.marked = new Set();
    state.lastAction += ' — choose cards to discard.';
    render();
    return;
  }
  if (state.phase === 'action2') {
    showdown();
    return;
  }
  render();
}

function doDraw() {
  if (state.phase !== 'draw') return;
  const discards = Array.from(state.marked);
  // player draws first
  const kept = state.me.cards.filter((c, i) => !state.marked.has(i));
  state.me.cards = kept;
  discards.forEach(() => state.me.cards.push(state.deck.pop()));

  // CPU decides its draw
  const s = cpuStrength();
  let keepCount = 5;
  if (s < 0.3) keepCount = 1;
  else if (s < 0.45) keepCount = 3;
  else if (s < 0.6) keepCount = 4;
  else keepCount = 5;
  const cpuKeeps = pickCpuKeeps(state.cpu.cards, keepCount);
  const cpuDiscardIdx = [];
  state.cpu.cards.forEach((c, i) => { if (!cpuKeeps.includes(i)) cpuDiscardIdx.push(i); });
  const cpuNew = cpuDiscardIdx.map(() => state.deck.pop());
  state.cpu.cards = state.cpu.cards.filter((c, i) => cpuKeeps.includes(i)).concat(cpuNew);

  // rig correction after draws (best effort): CPU redraws until outcome matches
  if (state.mode !== 'natural' && cpuDiscardIdx.length > 0) {
    for (let i = 0; i < 60; i++) {
      const pc = Cards.eval5(state.me.cards), cc = Cards.eval5(state.cpu.cards);
      const cmp = Cards.cmp5(pc, cc);
      if ((state.mode === 'win' && cmp > 0) || (state.mode === 'loss' && cmp < 0)) break;
      // redraw CPU's replaced cards from the deck
      for (let j = 0; j < cpuDiscardIdx.length; j++) {
        if (state.deck.length < 5) state.deck = freshDeck();
        state.cpu.cards[state.cpu.cards.length - cpuDiscardIdx.length + j] = state.deck.pop();
      }
    }
  }

  state.phase = 'action2';
  state.marked = new Set();
  state.betToCall = 0;
  state.lastAction = 'Draw complete. Second betting round.';
  render();
}

function pickCpuKeeps(cards, keepCount) {
  // keep best-scoring subset of size keepCount (simple heuristic)
  const idxs = cards.map((c, i) => i);
  if (keepCount >= 5) return idxs;
  if (keepCount <= 0) return [];
  const counts = {};
  cards.forEach(c => { counts[c.r] = (counts[c.r] || 0) + 1; });
  const scored = idxs.slice().sort((a, b) => {
    const sa = counts[cards[a].r] * 10 + cards[a].r;
    const sb = counts[cards[b].r] * 10 + cards[b].r;
    return sb - sa;
  });
  return scored.slice(0, keepCount).sort((a, b) => a - b);
}

function showdown() {
  state.phase = 'over';
  state.revealCpu = true;
  const pe = Cards.eval5(state.me.cards), ce = Cards.eval5(state.cpu.cards);
  const cmp = Cards.cmp5(pe, ce);
  let msg;
  if (cmp > 0) {
    Store.earn(state.pot);
    Store.record('fivedraw', true);
    msg = 'You win ' + UI.fmt(state.pot) + '! (' + pe.name + ' beats ' + ce.name + ')';
    UI.toast('+' + UI.fmt(state.pot) + ' chips — ' + pe.name + '!', 'ok');
  } else if (cmp < 0) {
    Store.record('fivedraw', false);
    msg = CPU_NAME + ' wins (' + ce.name + ' beats ' + pe.name + ').';
    UI.toast('You lost to ' + ce.name + '.', 'err');
  } else {
    const half = Math.floor(state.pot / 2);
    Store.earn(half);
    Store.record('fivedraw', false);
    msg = 'Split pot — both have ' + pe.name + '. You get ' + UI.fmt(half) + '.';
  }
  state.message = msg;
  state.pot = 0;
  state.busy = false;
  render();
}

function render() {
  const body = $('#body-fivedraw');
  if (!body) return;
  const phase = state.phase;

  const myEval = state.me.cards.length === 5 ? Cards.eval5(state.me.cards) : null;
  const cpuEval = state.revealCpu && state.cpu.cards.length === 5 ? Cards.eval5(state.cpu.cards) : null;

  function cardsRow(hand, pickable) {
    return '<div class="fd-cards' + (pickable ? ' pick' : '') + '">' +
      hand.map((c, i) => {
        const marked = state.marked.has(i) ? ' marked' : '';
        const face = pickable ? Cards.html(c, { cls: marked }) : Cards.html(c, { down: !state.revealCpu });
        return face;
      }).join('') + '</div>';
  }

  let actionHtml = '';
  if (phase === 'idle') {
    actionHtml = '<button class="btn btn-gold btn-lg" id="fd-start">🃏 New hand (ante ' + ANTE + ')</button>';
  } else if (phase === 'action1' || phase === 'action2') {
    if (state.betToCall > 0) {
      actionHtml =
        '<button class="btn btn-green" id="fd-call">Call ' + UI.fmt(state.betToCall) + '</button>' +
        '<button class="btn btn-red" id="fd-fold">Fold</button>' +
        '<span class="muted">Pot ' + UI.fmt(state.pot) + '</span>';
    } else {
      actionHtml =
        BET_SIZES.map(s => '<button class="btn btn-gold" data-bet="' + s + '"' +
          ((state.cpu.in >= CAP || state.me.in >= CAP) ? ' disabled' : '') + '>Bet ' + s + '</button>').join('') +
        '<button class="btn btn-blue" id="fd-check">Check</button>' +
        '<button class="btn btn-red" id="fd-fold">Fold</button>' +
        '<span class="muted">Pot ' + UI.fmt(state.pot) + '</span>';
    }
  } else if (phase === 'draw') {
    actionHtml =
      '<span class="muted">Click cards to mark them for discard (' + state.marked.size + ' marked)</span>' +
      '<button class="btn btn-gold" id="fd-draw">🎴 Draw</button>' +
      '<button class="btn btn-ghost" id="fd-standpat">Stand pat</button>';
  } else if (phase === 'over') {
    actionHtml = '<button class="btn btn-gold" id="fd-start">Play again</button>';
  }

  body.innerHTML =
    '<div class="fd-table">' +
      '<div class="felt">' +
        '<div class="fd-pot">POT: ' + UI.fmt(state.pot) + '</div>' +
        '<div class="fd-side' + (phase !== 'idle' && !state.cpu.folded && state.phase !== 'over' ? ' active' : '') + '" style="margin-top:10px">' +
          '<div class="fd-name"><span>🤖 ' + CPU_NAME + '</span><span class="fd-stack">bet this hand: ' + UI.fmt(state.cpu.in) + '</span></div>' +
          cardsRow(state.cpu.cards, false) +
          '<div class="fd-hand-name">' + (cpuEval ? cpuEval.name : (state.cpu.folded ? 'FOLDED' : (state.revealCpu ? '' : '…'))) + '</div>' +
        '</div>' +
        '<div class="fd-side' + (phase === 'action1' || phase === 'action2' ? ' active' : '') + '" style="margin-top:14px">' +
          '<div class="fd-name"><span>🙂 You</span><span class="fd-stack">bet this hand: ' + UI.fmt(state.me.in) + ' · balance ' + UI.fmt(Store.balance()) + '</span></div>' +
          cardsRow(state.me.cards, phase === 'draw') +
          '<div class="fd-hand-name">' + (myEval ? myEval.name : '') + (state.me.folded ? 'FOLDED' : '') + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="panel">' +
        '<div class="fd-actions">' + actionHtml + '</div>' +
        '<div class="bus-msg muted" style="margin-top:10px">' + (state.lastAction || '') + '</div>' +
        (state.message ? UI.banner(state.message,
          state.message.indexOf('You win') === 0 ? 'win' : state.message.indexOf('Split') === 0 ? 'push' : 'lose') : '') +
        '<p class="admin-note">Ante ' + ANTE + ' each. One bet per round (no re-raises), max ' + CAP + ' contribution per hand. ' +
        'Draw phase: discard any cards you like, then bet again and showdown. ' +
        'Five Card Draw hand rankings: high card &lt; pair &lt; two pair &lt; trips &lt; straight &lt; flush &lt; full house &lt; quads &lt; straight flush.</p>' +
      '</div>' +
    '</div>';

  const bind = (id, fn) => { const b = $(id); if (b) b.addEventListener('click', fn); };
  bind('#fd-start', startHand);
  bind('#fd-call', playerCall);
  bind('#fd-check', playerCheck);
  bind('#fd-fold', playerFold);
  bind('#fd-draw', doDraw);
  bind('#fd-standpat', () => { state.marked = new Set(); doDraw(); });
  body.querySelectorAll('[data-bet]').forEach(b => b.addEventListener('click', () => playerBet(+b.dataset.bet)));
  body.querySelectorAll('.fd-cards.pick .pcard').forEach((c, i) => c.addEventListener('click', () => {
    if (state.marked.has(i)) state.marked.delete(i); else state.marked.add(i);
    render();
  }));
}

Games.fivedraw = {
  id: 'fivedraw',
  meta: { name: '5 Card Draw', icon: '🎴', desc: 'Classic draw poker versus CPU · Big Mike. Ante, bet, draw, bet, showdown.' },
  howto:
    '<h4>Objective</h4><p>Make the best five-card hand against <strong>CPU · Big Mike</strong>. Standard rankings: high card → pair → two pair → three of a kind → straight → flush → full house → four of a kind → straight flush.</p>' +
    '<h4>Rounds</h4><ol>' +
    '<li><strong>Ante</strong> — both players pay ' + ANTE + ' chips to the pot.</li>' +
    '<li><strong>First betting round</strong> — you may Bet (10/25/50), Check, or Fold. One bet per round: if you bet, Mike calls or folds; if he bets, you Call or Fold. No re-raises.</li>' +
    '<li><strong>Draw</strong> — click any of your cards to mark them, then Draw (or Stand pat) to replace them with fresh cards. Mike draws according to his hand strength.</li>' +
    '<li><strong>Second betting round</strong> — same options again.</li>' +
    '<li><strong>Showdown</strong> — best hand takes the pot. Equal hands split it.</li></ol>' +
    '<h4>Tips</h4><ul><li>Folding saves chips when you face a big bet with a weak hand.</li><li>Three or more to a flush/straight is worth chasing; one pair usually isn\'t against a large bet.</li></ul>' +
    '<p class="muted">Max contribution: ' + CAP + ' chips per player per hand.</p>',
  init() {
    state.phase = 'idle'; state.pot = 0; state.me = { cards: [], in: 0, folded: false };
    state.cpu = { cards: [], in: 0, folded: false }; state.marked = new Set();
    state.revealCpu = false; state.message = ''; state.lastAction = ''; state.mode = 'natural';
  },
  enter() { render(); },
  leave() { /* folded/lost money already accounted; nothing pending */ }
};

})();
