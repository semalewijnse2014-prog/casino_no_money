/* ============================================================
   Baccarat — Player vs Banker (house), tie 8:1, banker 0.95:1.
   Three CPU guests place display-only bets for atmosphere.
   Rig: 'win'/'loss' re-deals until the bettor's side resolves
   the way the admin asked (capped retries, natural fallback).
   ============================================================ */
(function () {
'use strict';
const { $, $$, el, UI, Store, Rig, Cards, baccaratRound, randInt, choice } = window.CasinoCore;

const MIN_BET = 10;
const CPU_NAMES = ['Lucky Lucy', 'High-Roller Hank', 'Shoe-Shuffle Sam'];

const state = {
  shoe: null,
  bet: null,          // 'player' | 'banker' | 'tie'
  stake: 0,
  busy: false,
  result: null
};

function freshShoe() {
  const cards = Cards.shuffle(Cards.makeDeck(8));
  return { cards: cards, i: 0 };
}

function ensureShoe(n) {
  if (!state.shoe) state.shoe = freshShoe();
  if (state.shoe.i > state.shoe.cards.length - n) state.shoe = freshShoe();
}

function game() { return Games.baccarat; }

/* force the deal so `targetSide` wins; capped retries */
function dealForced(targetSide) {
  for (let attempt = 0; attempt < 400; attempt++) {
    ensureShoe(6);
    const r = baccaratRound(state.shoe);
    if (r.winner === targetSide) return r;
  }
  // fallback: play natural
  ensureShoe(6);
  return baccaratRound(state.shoe);
}

function settle(r) {
  const g = game();
  const bet = r.bet, stake = r.stake;
  if (r.winner === bet) {
    let delta;
    if (bet === 'banker') delta = Math.floor(stake * 0.95);
    else if (bet === 'tie') delta = stake * 8;
    else delta = stake;
    Store.earn(stake + delta);
    UI.toast('You win +' + UI.fmt(delta) + ' chips!', 'ok');
    Store.record(g.id, true);
  } else if (r.winner === 'tie') {
    Store.earn(stake); // tie refunds non-tie bets
    UI.toast('Tie — your bet is refunded.', '');
    Store.record(g.id, false);
  } else {
    UI.toast('The house takes it. −' + UI.fmt(stake), 'err');
    Store.record(g.id, false);
  }
}

function render() {
  const body = $('#body-baccarat');
  if (!body) return;
  const r = state.result;
  const banner = r
    ? UI.banner(
        (r.winner === 'player' ? 'PLAYER wins' : r.winner === 'banker' ? 'BANKER wins' : 'TIE') +
        ' — ' + r.pt + ' vs ' + r.bt +
        (r.bet ? ' · you bet ' + r.bet.toUpperCase() + ' ' + UI.fmt(r.stake) : ''),
        !r.bet ? '' : (r.winner === r.bet ? 'win' : (r.winner === 'tie' ? 'push' : 'lose')))
    : '';

  const cpuBets = state.cpuBets || [];
  const chipsHtml = (side) => cpuBets.filter(c => c.side === side)
    .map(c => '<span class="mini-chip">' + c.name.split(' ')[0] + ' ' + UI.fmt(c.amt) + '</span>').join('');

  body.innerHTML =
    '<div class="bac-layout">' +
      '<div class="felt">' +
        '<div class="bac-hands">' +
          '<div class="bac-hand"><h4>🃏 PLAYER</h4><div class="card-row" style="justify-content:center">' +
            (r ? r.p.map(c => Cards.html(c)).join('') : '<span class="muted">—</span>') +
          '</div><div class="total">' + (r ? 'Total ' + r.pt : '') + '</div></div>' +
          '<div class="bac-hand"><h4>🏦 BANKER</h4><div class="card-row" style="justify-content:center">' +
            (r ? r.b.map(c => Cards.html(c)).join('') : '<span class="muted">—</span>') +
          '</div><div class="total">' + (r ? 'Total ' + r.bt : '') + '</div></div>' +
        '</div>' +
        '<div class="bac-table" style="margin-top:16px">' +
          spot('player', 'PLAYER', 'Pays 1 : 1', chipsHtml('player')) +
          spot('banker', 'BANKER', 'Pays 0.95 : 1 (5% comm.)', chipsHtml('banker')) +
          spot('tie', 'TIE', 'Pays 8 : 1', chipsHtml('tie')) +
        '</div>' +
        banner +
      '</div>' +
      '<div class="panel">' +
        '<div class="row between">' +
          '<div><span class="muted">Your bet</span><br><strong class="gold" id="bac-betlabel">' +
            (state.bet ? state.bet.toUpperCase() + ' · ' + UI.fmt(state.stake) : 'pick a spot') + '</strong></div>' +
          '<div><span class="muted">Balance</span><br><strong class="big-num">' + UI.fmt(Store.balance()) + '</strong></div>' +
        '</div>' +
        '<div style="margin:14px 0 8px" id="bac-chips"></div>' +
        '<div class="row">' +
          '<button class="btn btn-gold btn-lg" id="bac-deal"' + (state.busy ? ' disabled' : '') + '>🃏 Deal</button>' +
          '<button class="btn btn-ghost" id="bac-clear"' + (state.busy ? ' disabled' : '') + '>Clear bet</button>' +
        '</div>' +
        '<p class="admin-note">Banker pays 0.95:1 (5% commission), tie pays 8:1. Non-tie bets push on a tie. ' +
        'Minimum bet ' + MIN_BET + ' chips. The three guests at the table bet for show only.</p>' +
      '</div>' +
    '</div>';

  const chipBar = UI.chips([5, 10, 25, 50, 100, 250], 10);
  $('#bac-chips').appendChild(chipBar.root);
  state.chipVal = chipBar.get();
  chipBar.root.addEventListener('click', () => { state.chipVal = chipBar.get(); });

  $$('.bac-spot', body).forEach(s => s.addEventListener('click', () => {
    if (state.busy) return;
    const amt = state.chipVal || 10;
    if (!Store.spend(amt)) { UI.toast('Not enough chips!', 'err'); return; }
    if (!state.bet || state.stake <= 0) { state.bet = s.dataset.side; state.stake = 0; }
    if (state.bet !== s.dataset.side) {
      // switching side: refund previous stake
      Store.earn(state.stake);
      state.bet = s.dataset.side; state.stake = 0;
    }
    state.stake += amt;
    render();
  }));

  $('#bac-deal').addEventListener('click', deal);
  $('#bac-clear').addEventListener('click', () => {
    if (state.busy) return;
    if (state.stake > 0) Store.earn(state.stake);
    state.bet = null; state.stake = 0; state.result = null;
    render();
  });
}

function spot(side, title, odds, cpuChips) {
  const sel = state.bet === side ? ' sel' : '';
  return '<div class="bac-spot' + sel + '" data-side="' + side + '">' +
    '<h4>' + title + '</h4><div class="odds">' + odds + '</div>' +
    '<div class="spot-chips">' + cpuChips + '</div>' +
    (state.bet === side && state.stake > 0 ? '<span class="mini-chip">You ' + UI.fmt(state.stake) + '</span>' : '') +
    '</div>';
}

function deal() {
  if (state.busy) return;
  if (!state.bet || state.stake <= 0) { UI.toast('Place a bet first.', 'err'); return; }
  state.busy = true;
  render();

  // CPU guests bet for show
  state.cpuBets = CPU_NAMES.map(n => ({ name: n, side: choice(['player', 'banker', 'banker', 'tie']), amt: randInt(1, 10) * 10 }));

  const mode = Rig.roll('baccarat');
  const target = mode === 'win' ? state.bet : (mode === 'loss'
    ? (state.bet === 'player' ? 'banker' : state.bet === 'banker' ? 'player' : choice(['player', 'banker']))
    : null);

  setTimeout(() => {
    const r = target ? dealForced(target) : (ensureShoe(6), baccaratRound(state.shoe));
    r.bet = state.bet;
    r.stake = state.stake;
    state.result = r;
    state.busy = false;
    settle(r);
    state.bet = null; // stake has been settled — no refund on side-switch
    state.stake = 0;
    render();
  }, 450);
}

Games.baccarat = {
  id: 'baccarat',
  meta: { name: 'Baccarat', icon: '🃏', desc: 'Back the Player or the Banker. Simple card game with classy odds — tie pays 8:1.' },
  howto:
    '<h4>Objective</h4><p>Which hand gets closer to 9 points — <strong>Player</strong> or <strong>Banker</strong>? You bet on one of them (or a tie) before the deal.</p>' +
    '<h4>Card values</h4><ul><li>2–9 = face value</li><li>10, J, Q, K = 0</li><li>Ace = 1</li></ul>' +
    '<p>Each side gets two cards, and a third card may be dealt following fixed rules (you don\'t control the cards — only the bet). Totals are counted mod 10, so 7 + 6 = 3.</p>' +
    '<h4>Payouts</h4><table><tr><th>Bet</th><th>Pays</th></tr>' +
    '<tr><td>Player</td><td>1 : 1</td></tr><tr><td>Banker</td><td>0.95 : 1 (5% commission)</td></tr>' +
    '<tr><td>Tie</td><td>8 : 1</td></tr></table>' +
    '<p>If the round ends in a tie, Player/Banker bets are <em>pushed</em> (returned).</p>' +
    '<h4>How to play</h4><ol><li>Choose a chip size.</li><li>Click Player, Banker or Tie to put chips on it (click again to add more).</li><li>Press <span class="kbd">Deal</span> and watch the cards.</li></ol>' +
    '<p class="muted">Minimum bet: ' + MIN_BET + ' chips. Three CPU guests bet alongside you for atmosphere (display only).</p>',
  init() { state.shoe = freshShoe(); state.bet = null; state.stake = 0; state.result = null; state.busy = false; state.cpuBets = []; },
  enter() { render(); },
  leave() { if (state.stake > 0 && !state.busy) { Store.earn(state.stake); state.bet = null; state.stake = 0; } }
};

})();
