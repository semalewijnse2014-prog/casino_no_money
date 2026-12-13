/* ============================================================
   Admin panel — lock/unlock games, give currency, rig the
   win chance (0..1) per game, view stats, change password.
   ============================================================ */
(function () {
'use strict';
const { $, $$, el, UI, Store, Rig } = window.CasinoCore;

const state = { authed: false };

function gameList() {
  return ['baccarat', 'blackjack', 'roulette', 'fivedraw', 'horse', 'bus', 'keno', 'plinko']
    .map(id => Games[id]).filter(Boolean);
}

function render(root) {
  if (!state.authed) { renderLogin(root); return; }

  const games = gameList();

  const lockRows = games.map(g => {
    const locked = Store.locked(g.id);
    const st = Store.stat(g.id);
    return '<div class="admin-row">' +
      '<div class="ar-name">' + g.meta.icon + ' ' + g.meta.name +
        ' <span class="ar-stats">· ' + st.plays + ' rounds · ' + st.wins + ' wins</span></div>' +
      '<label class="switch" title="Lock or unlock this game">' +
        '<input type="checkbox" data-lock="' + g.id + '"' + (locked ? ' checked' : '') + '>' +
        '<span class="slider-sw"></span>' +
      '</label>' +
      '<span class="rig-state" data-lockstate="' + g.id + '">' + (locked ? '🔒 locked' : '🟢 open') + '</span>' +
      '</div>';
  }).join('');

  const rigRows = games.map(g => {
    const r = Store.rig(g.id);
    return '<div class="admin-row">' +
      '<div class="ar-name" style="min-width:150px">' + g.meta.icon + ' ' + g.meta.name + '</div>' +
      '<div class="rig-slider">' +
        '<input type="range" min="0" max="1" step="0.01" value="' + r + '" data-rig="' + g.id + '">' +
        '<span class="rig-val" data-rigval="' + g.id + '">' + r.toFixed(2) + '</span>' +
      '</div>' +
      '<span class="rig-state" data-rigstate="' + g.id + '">' + Rig.label(r) + '</span>' +
      '<button class="btn btn-ghost btn-sm" data-rigreset="' + g.id + '" title="Reset to 0.5 (fair)">↺</button>' +
      '</div>';
  }).join('');

  root.innerHTML =
    '<div class="game-head">' +
      '<a class="btn btn-ghost btn-sm" href="#/">← Lobby</a>' +
      '<h2>⚙ Admin panel</h2>' +
      '<button class="btn btn-ghost btn-sm" id="adm-logout">Log out</button>' +
    '</div>' +

    '<div class="admin-grid">' +

      '<div class="admin-card">' +
        '<h3>💰 Give currency</h3>' +
        '<div class="row">' +
          '<input type="number" id="adm-give" min="1" step="1" value="1000" style="width:140px">' +
          '<button class="btn btn-green" id="adm-give-btn">Give</button>' +
        '</div>' +
        '<div class="row" style="margin-top:10px">' +
          '<button class="btn btn-ghost btn-sm" data-quick="100">+100</button>' +
          '<button class="btn btn-ghost btn-sm" data-quick="1000">+1 000</button>' +
          '<button class="btn btn-ghost btn-sm" data-quick="10000">+10 000</button>' +
        '</div>' +
        '<div class="admin-row" style="margin-top:12px">' +
          '<div class="ar-name">Current balance</div>' +
          '<strong class="gold" id="adm-balance">' + UI.fmt(Store.balance()) + '</strong>' +
        '</div>' +
        '<div class="row" style="margin-top:8px">' +
          '<input type="number" id="adm-set" min="0" step="1" placeholder="set balance…" style="width:140px">' +
          '<button class="btn btn-blue btn-sm" id="adm-set-btn">Set</button>' +
        '</div>' +
        '<p class="admin-note">Chips are fake and only stored in this browser (localStorage). Giving currency is instant.</p>' +
      '</div>' +

      '<div class="admin-card">' +
        '<h3>🔒 Lock / unlock games</h3>' +
        lockRows +
        '<p class="admin-note">Locked games are hidden behind a lock screen in the lobby and cannot be played until unlocked.</p>' +
      '</div>' +

      '<div class="admin-card" style="grid-column:1/-1">' +
        '<h3>🎲 Rig winchances (0 → 1)</h3>' +
        rigRows +
        '<div class="row" style="margin-top:12px">' +
          '<span class="muted" style="font-size:13px">Set all games to:</span>' +
          '<input type="number" id="adm-rigall" min="0" max="1" step="0.01" value="0.5" style="width:100px">' +
          '<button class="btn btn-blue btn-sm" id="adm-rigall-btn">Apply</button>' +
          '<button class="btn btn-ghost btn-sm" id="adm-rigrand-btn">Surprise me</button>' +
        '</div>' +
        '<p class="admin-note">' +
          '<strong>0.50 = fair</strong> — the game plays with its normal odds. ' +
          'Above 0.50 the player is favoured (0.75 = a forced win 50% of the time, otherwise natural play), ' +
          'below 0.50 the house is favoured (0.25 = a forced loss 50% of the time). ' +
          '0 = the player can never win, 1 = the player always wins.' +
        '</p>' +
      '</div>' +

      '<div class="admin-card">' +
        '<h3>🔑 Password</h3>' +
        '<div class="row">' +
          '<input type="password" id="adm-pass" placeholder="new password" style="width:160px">' +
          '<button class="btn btn-blue btn-sm" id="adm-pass-btn">Change</button>' +
        '</div>' +
        '<p class="admin-note">Default password is <span class="kbd">admin</span>. Stored in this browser only.</p>' +
      '</div>' +

      '<div class="admin-card admin-danger">' +
        '<h3>⚠ Danger zone</h3>' +
        '<button class="btn btn-red btn-sm" id="adm-reset">Reset ALL data</button>' +
        '<p class="admin-note">Clears balance, locks, rig settings, stats and password back to defaults.</p>' +
      '</div>' +

    '</div>';

  wire(root);
}

function wire(root) {
  const bind = (id, ev, fn) => { const b = $(id, root); if (b) b.addEventListener(ev, fn); };

  bind('#adm-logout', 'click', () => { state.authed = false; render(root); UI.toast('Logged out.', ''); });

  // give currency
  bind('#adm-give-btn', 'click', () => {
    const v = +$('#adm-give', root).value;
    if (!(v > 0)) { UI.toast('Enter a positive amount.', 'err'); return; }
    Store.earn(v);
    $('#adm-balance', root).textContent = UI.fmt(Store.balance());
    UI.toast('Gave ' + UI.fmt(v) + ' chips.', 'ok');
  });
  root.querySelectorAll('[data-quick]').forEach(b => b.addEventListener('click', () => {
    Store.earn(+b.dataset.quick);
    $('#adm-balance', root).textContent = UI.fmt(Store.balance());
    UI.toast('Gave ' + UI.fmt(+b.dataset.quick) + ' chips.', 'ok');
  }));
  bind('#adm-set-btn', 'click', () => {
    const v = +$('#adm-set', root).value;
    if (!isFinite(v) || v < 0) { UI.toast('Enter a valid balance.', 'err'); return; }
    Store.setBalance(v);
    $('#adm-balance', root).textContent = UI.fmt(Store.balance());
    UI.toast('Balance set to ' + UI.fmt(v) + '.', 'ok');
  });

  // locks
  root.querySelectorAll('[data-lock]').forEach(cb => cb.addEventListener('change', () => {
    const id = cb.dataset.lock;
    Store.setLocked(id, cb.checked);
    const lbl = $('[data-lockstate="' + id + '"]', root);
    if (lbl) lbl.textContent = cb.checked ? '🔒 locked' : '🟢 open';
    UI.toast(Games[id].meta.name + (cb.checked ? ' locked.' : ' unlocked.'), cb.checked ? 'err' : 'ok');
  }));

  // rig sliders
  root.querySelectorAll('[data-rig]').forEach(sl => sl.addEventListener('input', () => {
    const id = sl.dataset.rig;
    const v = +sl.value;
    Store.setRig(id, v);
    const val = $('[data-rigval="' + id + '"]', root);
    const st = $('[data-rigstate="' + id + '"]', root);
    if (val) val.textContent = v.toFixed(2);
    if (st) st.textContent = Rig.label(v);
  }));
  root.querySelectorAll('[data-rigreset]').forEach(b => b.addEventListener('click', () => {
    const id = b.dataset.rigreset;
    Store.setRig(id, 0.5);
    const sl = $('[data-rig="' + id + '"]', root);
    if (sl) sl.value = 0.5;
    const val = $('[data-rigval="' + id + '"]', root);
    const st = $('[data-rigstate="' + id + '"]', root);
    if (val) val.textContent = '0.50';
    if (st) st.textContent = Rig.label(0.5);
  }));
  bind('#adm-rigall-btn', 'click', () => {
    let v = +$('#adm-rigall', root).value;
    if (!isFinite(v)) return;
    v = Math.max(0, Math.min(1, v));
    gameList().forEach(g => Store.setRig(g.id, v));
    UI.toast('All games rigged to ' + v.toFixed(2) + '.', 'ok');
    render(root);
  });
  bind('#adm-rigrand-btn', 'click', () => {
    gameList().forEach(g => Store.setRig(g.id, Math.round(Math.random() * 100) / 100));
    UI.toast('Random rig applied.', 'ok');
    render(root);
  });

  // password
  bind('#adm-pass-btn', 'click', () => {
    const v = $('#adm-pass', root).value;
    if (v.length < 3) { UI.toast('Password must be at least 3 characters.', 'err'); return; }
    Store.state.adminPass = v;
    Store.save();
    $('#adm-pass', root).value = '';
    UI.toast('Password changed.', 'ok');
  });

  // reset
  bind('#adm-reset', 'click', () => {
    if (!confirm('Reset everything (balance, locks, rigs, stats, password)?')) return;
    Store.reset();
    UI.toast('All data reset.', 'ok');
    render(root);
  });
}

function renderLogin(root) {
  root.innerHTML =
    '<div class="admin-login panel">' +
      '<h2>⚙ Admin login</h2>' +
      '<p>Enter the admin password to manage games, currency and win chances.</p>' +
      '<div class="row" style="margin-top:14px">' +
        '<input type="password" id="adm-login-pass" placeholder="password" style="flex:1">' +
        '<button class="btn btn-gold" id="adm-login-btn">Log in</button>' +
      '</div>' +
      '<p class="admin-note">Default password: <span class="kbd">admin</span></p>' +
    '</div>';
  const doLogin = () => {
    const v = $('#adm-login-pass', root).value;
    if (v === (Store.state.adminPass || 'admin')) {
      state.authed = true;
      render(root);
      UI.toast('Welcome, boss.', 'ok');
    } else {
      UI.toast('Wrong password.', 'err');
    }
  };
  $('#adm-login-btn', root).addEventListener('click', doLogin);
  $('#adm-login-pass', root).addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });
  $('#adm-login-pass', root).focus();
}

window.Admin = { render: render };

})();
