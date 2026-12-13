/* ============================================================
   Main — boot, lobby grid, wiring.
   ============================================================ */
(function () {
'use strict';
const { $, UI, Store, Router, setLobbyRenderer } = window.CasinoCore;

const ORDER = ['baccarat', 'blackjack', 'roulette', 'fivedraw', 'horse', 'bus', 'keno', 'plinko'];

function renderLobby() {
  const grid = $('#lobby-grid');
  if (!grid) return;
  grid.innerHTML = ORDER.map(id => {
    const g = Games[id];
    if (!g || !g.meta) return '';
    const locked = Store.locked(id);
    const st = Store.stat(id);
    const statLine = st.plays > 0
      ? '<div class="gc-stat">' + st.plays + ' rounds played · ' + st.wins + ' wins</div>'
      : '<div class="gc-stat">Not played yet</div>';
    return '<div class="game-card' + (locked ? ' locked' : '') + '" data-go="' + id + '">' +
      (locked ? '<div class="gc-lock">🔒</div>' : '') +
      '<div class="gc-icon">' + g.meta.icon + '</div>' +
      '<h3>' + g.meta.name + '</h3>' +
      '<p>' + (locked ? 'Locked by the admin.' : g.meta.desc) + '</p>' +
      statLine +
      '<div class="gc-go">' + (locked ? 'Unavailable' : 'Play →') + '</div>' +
      '</div>';
  }).join('');

  grid.querySelectorAll('[data-go]').forEach(c => c.addEventListener('click', () => {
    const id = c.dataset.go;
    if (Store.locked(id)) { UI.toast('🔒 That game is locked by the admin.', 'err'); return; }
    Router.go('#/g/' + id);
  }));
}

function boot() {
  Store.init();
  UI.refreshBalance();
  setLobbyRenderer(renderLobby);
  Router.init();

  // broken-balance faucet: if the player is flat broke, offer free chips
  const checkFaucet = () => {
    if (Store.balance() < 5 && !sessionStorage.getItem('cnm_faucet')) {
      sessionStorage.setItem('cnm_faucet', '1');
      UI.modal('🪙 You\'re broke!',
        '<p>The chips are gone… but this casino has no money anyway.</p>' +
        '<p>Take <strong>500 free chips</strong> to get back on your feet — or ask the admin.</p>' +
        '<div class="row center"><button class="btn btn-gold btn-lg" id="faucet-btn">Claim 500 chips</button></div>');
      const b = document.getElementById('faucet-btn');
      if (b) b.addEventListener('click', () => {
        Store.earn(500);
        document.getElementById('modal-root').innerHTML = '';
        UI.toast('+500 free chips.', 'ok');
      });
    }
  };
  window.addEventListener('hashchange', () => setTimeout(checkFaucet, 300));
  setTimeout(checkFaucet, 800);

  console.log('%cCasino No Money%c — fake chips only 🎲',
    'background:#f2c14e;color:#14202e;padding:2px 8px;border-radius:4px;font-weight:bold', '');
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();

})();
