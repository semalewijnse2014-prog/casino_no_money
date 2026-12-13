/* ============================================================
   Casino No Money — core
   Storage, rigging engine, shared UI helpers, cards & poker
   hand evaluation, hash router.
   ============================================================ */
(function () {
'use strict';

window.Games = window.Games || {};

/* ---------------- utils ---------------- */
function $(sel, root) { return (root || document).querySelector(sel); }
function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
}
function round2(x) { return Math.round(x * 100) / 100; }
function randInt(a, b) { return a + Math.floor(Math.random() * (b - a + 1)); }
function choice(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

/* ---------------- store ---------------- */
const DEFAULT_STATE = {
  balance: 1000,
  locks: {},
  rigs: {},
  stats: {},
  adminPass: 'admin'
};
const STORE_KEY = 'casino_no_money_v1';

const Store = {
  state: null,
  init() {
    let s = null;
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) s = JSON.parse(raw);
    } catch (e) { /* corrupted storage -> defaults */ }
    this.state = Object.assign({}, DEFAULT_STATE, s || {});
    this.state.locks = this.state.locks || {};
    this.state.rigs = this.state.rigs || {};
    this.state.stats = this.state.stats || {};
    if (typeof this.state.balance !== 'number' || !isFinite(this.state.balance)) this.state.balance = 1000;
    this.save();
  },
  save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(this.state)); } catch (e) {}
  },
  balance() { return this.state.balance; },
  earn(a) {
    a = +a;
    if (!(a > 0)) return;
    this.state.balance = round2(this.state.balance + a);
    this.save(); UI.refreshBalance();
  },
  spend(a) {
    a = +a;
    if (!(a > 0)) return false;
    if (this.state.balance + 1e-9 < a) return false;
    this.state.balance = round2(this.state.balance - a);
    this.save(); UI.refreshBalance();
    return true;
  },
  setBalance(a) {
    a = +a;
    if (!isFinite(a) || a < 0) return;
    this.state.balance = round2(a);
    this.save(); UI.refreshBalance();
  },
  locked(id) { return !!this.state.locks[id]; },
  setLocked(id, v) { this.state.locks[id] = !!v; this.save(); },
  rig(id) {
    const v = this.state.rigs[id];
    return (typeof v === 'number' && v >= 0 && v <= 1) ? v : 0.5;
  },
  setRig(id, v) {
    v = Math.max(0, Math.min(1, +v));
    if (!isFinite(v)) v = 0.5;
    this.state.rigs[id] = v; this.save();
  },
  stat(id) {
    if (!this.state.stats[id]) this.state.stats[id] = { plays: 0, wins: 0 };
    return this.state.stats[id];
  },
  record(id, won) {
    const s = this.stat(id);
    s.plays++;
    if (won) s.wins++;
    this.save();
  },
  reset() {
    this.state = JSON.parse(JSON.stringify(DEFAULT_STATE));
    this.save(); UI.refreshBalance();
  }
};

/* ---------------- rigging engine ----------------
   Each game has a rig value in [0,1], default 0.5 (= normal odds).
   Before a round resolves:
     rig > 0.5 : with probability (2*rig - 1) the round is FORCED to a win,
                  otherwise it plays out naturally.
     rig < 0.5 : with probability (1 - 2*rig) the round is FORCED to a loss,
                  otherwise it plays out naturally.
     rig = 0.5 : always natural.
   Games implement forceWin()/forceLoss() by constructing the outcome.       */
const Rig = {
  roll(id) {
    const r = Store.rig(id);
    if (r > 0.5) return Math.random() < (2 * r - 1) ? 'win' : 'natural';
    if (r < 0.5) return Math.random() < (1 - 2 * r) ? 'loss' : 'natural';
    return 'natural';
  },
  label(r) {
    if (r === 0.5) return 'fair (0.5)';
    return r > 0.5 ? 'player-favoured' : 'house-favoured';
  }
};

/* ---------------- shared UI ---------------- */
const UI = {
  fmt(a) {
    a = +a || 0;
    const neg = a < 0; a = Math.abs(a);
    const hasDec = Math.abs(a - Math.round(a)) > 1e-9;
    let s = hasDec ? a.toFixed(2) : String(Math.round(a));
    const parts = s.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-' : '') + parts.join('.');
  },
  refreshBalance() {
    const b = $('#balance');
    if (b) b.textContent = UI.fmt(Store.balance());
  },
  toast(msg, type) {
    const root = $('#toast-root');
    if (!root) return;
    const t = el('div', 'toast' + (type ? ' toast-' + type : ''), msg);
    root.appendChild(t);
    requestAnimationFrame(() => t.classList.add('show'));
    setTimeout(() => {
      t.classList.remove('show');
      setTimeout(() => t.remove(), 350);
    }, 2600);
  },
  /* modal: returns close fn */
  modal(title, bodyHtml, opts) {
    opts = opts || {};
    const root = $('#modal-root');
    const wrap = el('div', 'modal-backdrop');
    const box = el('div', 'modal' + (opts.wide ? ' modal-wide' : ''));
    box.innerHTML =
      '<div class="modal-head"><h3>' + title + '</h3><button class="modal-x" aria-label="Close">✕</button></div>' +
      '<div class="modal-body">' + bodyHtml + '</div>';
    wrap.appendChild(box);
    root.appendChild(wrap);
    const close = () => { wrap.classList.remove('in'); setTimeout(() => wrap.remove(), 200); };
    wrap.addEventListener('click', e => { if (e.target === wrap) close(); });
    box.querySelector('.modal-x').addEventListener('click', close);
    requestAnimationFrame(() => wrap.classList.add('in'));
    if (!opts.sticky) document.addEventListener('keydown', function esc(e) {
      if (e.key === 'Escape') { close(); document.removeEventListener('keydown', esc); }
    });
    return close;
  },
  howto(game) {
    if (!game || !game.howto) return;
    UI.modal('❓ How to play — ' + game.name, game.howto, { wide: true });
  },
  /* shared game-view header */
  gameHeader(game) {
    return '<div class="game-head">' +
      '<a class="btn btn-ghost btn-sm" href="#/">← Lobby</a>' +
      '<h2>' + game.icon + ' ' + game.name + '</h2>' +
      '<button class="btn btn-ghost btn-sm howto-btn">❓ How to play</button>' +
      '</div>';
  },
  /* chip selector: values array, onchange(value). Returns {root, get, set, reset} */
  chips(values, initial, onchange) {
    const root = el('div', 'chips');
    let cur = initial != null ? initial : values[0];
    values.forEach(v => {
      const c = el('button', 'chip' + (v === cur ? ' sel' : ''), UI.fmt(v));
      c.dataset.v = v;
      c.title = 'Bet ' + UI.fmt(v) + ' chips';
      c.addEventListener('click', () => {
        cur = v;
        $$('.chip', root).forEach(x => x.classList.toggle('sel', +x.dataset.v === v));
        if (onchange) onchange(v);
      });
      root.appendChild(c);
    });
    return {
      root,
      get: () => cur,
      set: (v) => { const b = $$('.chip', root).find(x => +x.dataset.v === v); if (b) b.click(); }
    };
  },
  /* result banner html */
  banner(text, cls) { return '<div class="banner ' + (cls || '') + '">' + text + '</div>'; },
  /* locked overlay html for a game view */
  lockedHtml() {
    return UI.gameHeader({ name: 'Locked', icon: '🔒' }) +
      '<div class="locked-box"><div class="locked-icon">🔒</div>' +
      '<p>This game has been <strong>locked by the admin</strong>.</p>' +
      '<a class="btn btn-gold" href="#/">Back to lobby</a></div>';
  }
};

/* ---------------- cards & decks ---------------- */
const SUIT_CHARS = { S: '♠', H: '♥', D: '♦', C: '♣' };
const RANK_LABELS = { 2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10', 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };

const Cards = {
  makeDeck(nDecks) {
    nDecks = nDecks || 1;
    const d = [];
    for (let k = 0; k < nDecks; k++)
      for (const s of ['S', 'H', 'D', 'C'])
        for (let r = 2; r <= 14; r++) d.push({ r: r, s: s });
    return d;
  },
  shuffle,
  label(r) { return RANK_LABELS[r]; },
  isRed(s) { return s === 'H' || s === 'D'; },
  /* html string for a playing card. opts: {down:bool, cls:string, small:bool} */
  html(c, opts) {
    opts = opts || {};
    if (opts.down || !c) {
      return '<div class="pcard face-down ' + (opts.cls || '') + '"><div class="pc-back"></div></div>';
    }
    const red = Cards.isRed(c.s) ? 'red' : 'black';
    const lab = RANK_LABELS[c.r];
    const sc = SUIT_CHARS[c.s];
    return '<div class="pcard ' + red + ' ' + (opts.cls || '') + '">' +
      '<span class="pc-corner">' + lab + '<br>' + sc + '</span>' +
      '<span class="pc-center">' + sc + '</span>' +
      '<span class="pc-corner pc-corner-br">' + lab + '<br>' + sc + '</span>' +
      '</div>';
  },
  /* baccarat point total: aces=1, 10s/faces=0, others pip */
  baccTotal(cards) {
    let t = 0;
    for (const c of cards) t += (c.r >= 10 ? 0 : c.r);
    return t % 10;
  },
  /* blackjack value, soft = has usable ace */
  bjValue(hand) {
    let t = 0, aces = 0;
    for (const c of hand) {
      if (c.r === 14) { aces++; t += 11; }
      else if (c.r >= 10) t += 10;
      else t += c.r;
    }
    while (t > 21 && aces > 0) { t -= 10; aces--; }
    return { total: t, soft: aces > 0 };
  },
  isBlackjack(hand) { return hand.length === 2 && Cards.bjValue(hand).total === 21; },
  /* ---- 5-card poker evaluation ----
     returns {cat: 0..8, tb: [tiebreaks], name} */
  eval5(hand) {
    const rs = hand.map(c => c.r).sort((a, b) => b - a);
    const suits = hand.map(c => c.s);
    const flush = suits.every(s => s === suits[0]);
    const uniq = Array.from(new Set(rs));
    let straight = false, highStraight = 0;
    if (uniq.length === 5) {
      if (uniq[0] - uniq[4] === 4) { straight = true; highStraight = uniq[0]; }
      // wheel: A-2-3-4-5
      if (uniq[0] === 14 && uniq[1] === 5 && uniq[4] === 2) { straight = true; highStraight = 5; }
    }
    // rank counts
    const counts = {};
    for (const r of rs) counts[r] = (counts[r] || 0) + 1;
    const groups = Object.keys(counts).map(r => ({ r: +r, n: counts[r] }))
      .sort((a, b) => (b.n - a.n) || (b.r - a.r));
    let cat, tb;
    if (straight && flush) { cat = 8; tb = [highStraight]; }
    else if (groups[0].n === 4) { cat = 7; tb = [groups[0].r, groups[1].r]; }
    else if (groups[0].n === 3 && groups[1].n === 2) { cat = 6; tb = [groups[0].r, groups[1].r]; }
    else if (flush) { cat = 5; tb = rs; }
    else if (straight) { cat = 4; tb = [highStraight]; }
    else if (groups[0].n === 3) { cat = 3; tb = [groups[0].r, groups[1].r, groups[2].r]; }
    else if (groups[0].n === 2 && groups[1].n === 2) { cat = 2; tb = [groups[0].r, groups[1].r, groups[2].r]; }
    else if (groups[0].n === 2) { cat = 1; tb = [groups[0].r, groups[1].r, groups[2].r, groups[3].r]; }
    else { cat = 0; tb = rs; }
    return { cat: cat, tb: tb, name: HAND_NAMES[cat] };
  },
  cmp5(a, b) {
    if (a.cat !== b.cat) return a.cat - b.cat;
    const n = Math.max(a.tb.length, b.tb.length);
    for (let i = 0; i < n; i++) {
      const x = a.tb[i] || 0, y = b.tb[i] || 0;
      if (x !== y) return x - y;
    }
    return 0;
  }
};
const HAND_NAMES = ['High card', 'One pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush', 'Full house', 'Four of a kind', 'Straight flush'];

/* ---------------- baccarat dealing (pure) ---------------- */
/* deals from an array shoe via idx object {cards, i}; returns full round */
function baccaratRound(shoe) {
  const draw = () => shoe.cards[shoe.i++];
  const p = [draw(), draw()], b = [draw(), draw()];
  let pt = Cards.baccTotal(p), bt = Cards.baccTotal(b);
  const natural = (pt >= 8 || bt >= 8);
  let pThird = null;
  if (!natural) {
    if (pt <= 5) { pThird = draw(); p.push(pThird); pt = Cards.baccTotal(p); }
    // banker third-card tableau
    let bDraw = false;
    if (pThird) {
      const pv = (pThird.r === 14 ? 1 : (pThird.r >= 10 ? 0 : pThird.r));
      if (bt <= 2) bDraw = true;
      else if (bt === 3) bDraw = (pv !== 8);
      else if (bt === 4) bDraw = (pv >= 2 && pv <= 7);
      else if (bt === 5) bDraw = (pv >= 4 && pv <= 7);
      else if (bt === 6) bDraw = (pv === 6 || pv === 7);
      else bDraw = false; // bt === 7 stands
    } else {
      bDraw = bt <= 5;
    }
    if (bDraw) { const c = draw(); b.push(c); bt = Cards.baccTotal(b); }
  }
  const winner = pt > bt ? 'player' : (bt > pt ? 'banker' : 'tie');
  return { p: p, b: b, pt: pt, bt: bt, winner: winner };
}

/* ---------------- keno paytable (pure) ---------------- */
function binom(n, k) {
  if (k < 0 || k > n) return 0;
  k = Math.min(k, n - k);
  let r = 1;
  for (let i = 1; i <= k; i++) r = r * (n - k + i) / i;
  return r;
}
/* probability of exactly h hits when k numbers picked, 20 drawn from 80 */
function kenoHitProb(k, h) {
  if (h < 0 || h > k || h > 20 || k - h > 60) return 0;
  return binom(k, h) * binom(80 - k, 20 - h) / binom(80, 20);
}
/* build a paytable (multiplier of stake) for k picks:
   pays from w = ceil(0.3*k) hits upward, growing 3x per hit, scaled so
   expected value ~ 0.90 of stake. Returns {w, pay:{h:mult}, winHit} where
   winHit is the smallest hit count that returns more than the stake. */
function kenoPaytable(k) {
  const w = Math.max(1, Math.ceil(k * 0.3));
  let sum = 0;
  for (let h = w; h <= k; h++) sum += kenoHitProb(k, h) * Math.pow(3, h - w);
  let c = sum > 0 ? 0.9 / sum : 0;
  // guard: payout at max hits must exceed 1
  let w2 = w;
  while (w2 > 1 && c * Math.pow(3, k - w2) <= 1.01) { w2--; sum = 0; for (let h = w2; h <= k; h++) sum += kenoHitProb(k, h) * Math.pow(3, h - w2); c = sum > 0 ? 0.9 / sum : 0; }
  const pay = {};
  let winHit = k;
  for (let h = w2; h <= k; h++) {
    const v = Math.round(c * Math.pow(3, h - w2) * 100) / 100;
    pay[h] = v;
    if (winHit === k && v > 1.001) winHit = h;
  }
  if (c * Math.pow(3, k - w2) <= 1.001) winHit = -1; // no winning hit count (shouldn't happen)
  return { w: w2, pay: pay, winHit: winHit };
}

/* ---------------- router ---------------- */
const Router = {
  current: null,
  init() {
    window.addEventListener('hashchange', () => this.resolve());
    this.resolve();
  },
  go(h) { location.hash = h; },
  showView(id) {
    $$('.view').forEach(v => v.classList.toggle('active', v.id === id));
  },
  resolve() {
    const h = location.hash || '#/';
    const prev = this.current;
    if (prev && prev !== 'lobby' && Games[prev] && Games[prev].leave) {
      try { Games[prev].leave(); } catch (e) {}
    }
    if (h.indexOf('#/g/') === 0) {
      const id = h.slice(4);
      const g = Games[id];
      if (!g || !g.meta) { this.go('#/'); return; }
      if (Store.locked(id)) {
        this.current = null;
        this.showView('view-' + id);
        const v = $('#view-' + id);
        v.innerHTML = UI.lockedHtml();
        v.dataset.built = '0'; // force rebuild + re-init when unlocked
        window.scrollTo(0, 0);
        return;
      }
      this.current = id;
      this.showView('view-' + id);
      const v = $('#view-' + id);
      if (v.dataset.built !== '1') {
        v.innerHTML = UI.gameHeader(g) +
          '<div class="game-body" id="body-' + id + '"></div>';
        v.dataset.built = '1';
        g.init($('#body-' + id, v));
        const howBtn = v.querySelector('.howto-btn');
        if (howBtn) howBtn.addEventListener('click', () => UI.howto(g));
      }
      window.scrollTo(0, 0);
      if (g.enter) { try { g.enter(); } catch (e) {} }
      return;
    }
    if (h === '#/admin') {
      this.current = null;
      this.showView('view-admin');
      if (window.Admin && window.Admin.render) window.Admin.render($('#view-admin'));
      window.scrollTo(0, 0);
      return;
    }
    // lobby
    this.current = 'lobby';
    this.showView('view-lobby');
    if (mainRenderLobby) mainRenderLobby();
  }
};
let mainRenderLobby = null;
function setLobbyRenderer(fn) { mainRenderLobby = fn; }

/* expose */
window.CasinoCore = {
  $, $$, el, round2, randInt, choice, shuffle,
  Store, Rig, UI, Cards, Router, setLobbyRenderer,
  baccaratRound, kenoHitProb, kenoPaytable, HAND_NAMES
};

})();
