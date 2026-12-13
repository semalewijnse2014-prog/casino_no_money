/* Smoke test: boots the casino in jsdom and plays every game,
   verifies rigging (0 and 1), locks, admin actions and basics. */
const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
let passed = 0, failed = 0;
function ok(cond, label) {
  if (cond) { passed++; console.log('  ✓ ' + label); }
  else { failed++; console.log('  ✗ FAIL: ' + label); }
}
const wait = ms => new Promise(r => setTimeout(r, ms));

async function main() {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
    .replace(/<script src="[^"]+"><\/script>/g, '');
  const dom = new JSDOM(html, {
    url: 'http://localhost/',
    runScripts: 'dangerously',
    pretendToBeVisual: true
  });
  const w = dom.window;
  w.scrollTo = () => {};
  w.confirm = () => true;
  w.console.error = () => {};

  const files = [
    'js/core.js', 'js/games/baccarat.js', 'js/games/blackjack.js', 'js/games/roulette.js',
    'js/games/fivedraw.js', 'js/games/horse.js', 'js/games/bus.js', 'js/games/keno.js',
    'js/games/plinko.js', 'js/admin.js', 'js/main.js'
  ];
  for (const f of files) {
    const s = w.document.createElement('script');
    s.textContent = fs.readFileSync(path.join(root, f), 'utf8');
    w.document.body.appendChild(s);
  }
  w.sessionStorage.setItem('cnm_faucet', '1');

  const $ = sel => w.document.querySelector(sel);
  const $$ = sel => Array.from(w.document.querySelectorAll(sel));
  const click = sel => { const e = $(sel); if (!e) throw new Error('missing element: ' + sel); e.click(); };
  const nav = async h => { w.location.hash = h; await wait(80); };
  const core = w.CasinoCore;
  const Store = core.Store;
  const bal = () => Store.balance();
  const banner = () => $('.view.active .banner');

  /* ---------- shared engines ---------- */
  console.log('\n— shared engines —');
  const C = core.Cards;
  ok(C.eval5([{r:2,s:'S'},{r:3,s:'S'},{r:4,s:'S'},{r:5,s:'S'},{r:6,s:'S'}]).name === 'Straight flush', 'straight flush eval');
  ok(C.eval5([{r:14,s:'S'},{r:14,s:'H'},{r:14,s:'D'},{r:14,s:'C'},{r:2,s:'S'}]).name === 'Four of a kind', 'quads eval');
  ok(C.eval5([{r:9,s:'S'},{r:9,s:'H'},{r:9,s:'D'},{r:4,s:'C'},{r:4,s:'S'}]).name === 'Full house', 'full house eval');
  ok(C.eval5([{r:14,s:'S'},{r:13,s:'H'},{r:12,s:'D'},{r:11,s:'C'},{r:10,s:'S'}]).name === 'Straight', 'broadway straight eval');
  ok(C.eval5([{r:14,s:'S'},{r:2,s:'H'},{r:3,s:'D'},{r:4,s:'C'},{r:5,s:'S'}]).name === 'Straight', 'wheel straight eval');
  ok(C.cmp5(C.eval5([{r:9,s:'S'},{r:9,s:'H'},{r:9,s:'D'},{r:4,s:'C'},{r:4,s:'S'}]),
            C.eval5([{r:8,s:'S'},{r:8,s:'H'},{r:8,s:'D'},{r:7,s:'C'},{r:7,s:'S'}])) > 0, 'full house compares by rank');
  ok(C.bjValue([{r:14,s:'S'},{r:6,s:'H'}]).total === 17 && C.bjValue([{r:14,s:'S'},{r:6,s:'H'}]).soft, 'soft ace blackjack value');
  ok(C.bjValue([{r:14,s:'S'},{r:14,s:'H'},{r:9,s:'D'}]).total === 21, 'double ace collapse');
  {
    const shoe = { cards: C.makeDeck(8), i: 0 };
    core.shuffle(shoe.cards);
    let valid = true;
    for (let i = 0; i < 300; i++) {
      if (shoe.i > shoe.cards.length - 6) { shoe.cards = C.makeDeck(8); core.shuffle(shoe.cards); shoe.i = 0; }
      const r = core.baccaratRound(shoe);
      if (!['player','banker','tie'].includes(r.winner)) valid = false;
      if (r.pt < 0 || r.pt > 9 || r.bt < 0 || r.bt > 9) valid = false;
    }
    ok(valid, '300 baccarat rounds deal legally');
  }
  {
    let evOk = true, hitsOk = true;
    for (let k = 1; k <= 10; k++) {
      const pt = core.kenoPaytable(k);
      let ev = 0;
      for (let h = 0; h <= k; h++) ev += core.kenoHitProb(k, h) * (pt.pay[h] || 0);
      if (ev < 0.75 || ev > 1.05) { evOk = false; console.log('    k=' + k + ' EV=' + ev.toFixed(3)); }
      if (pt.winHit < 1 || pt.winHit > k) { hitsOk = false; console.log('    k=' + k + ' winHit=' + pt.winHit); }
    }
    ok(evOk, 'keno paytables have sane EV (~0.75-1.05)');
    ok(hitsOk, 'keno paytables all have a winning hit count');
  }
  {
    const origRandom = w.Math.random;
    let natural = 0, win = 0, loss = 0;
    Store.setRig('baccarat', 0.5);
    for (let i = 0; i < 500; i++) if (core.Rig.roll('baccarat') === 'natural') natural++;
    Store.setRig('baccarat', 1);
    for (let i = 0; i < 500; i++) if (core.Rig.roll('baccarat') === 'win') win++;
    Store.setRig('baccarat', 0);
    for (let i = 0; i < 500; i++) if (core.Rig.roll('baccarat') === 'loss') loss++;
    Store.setRig('baccarat', 0.5);
    w.Math.random = origRandom;
    ok(natural === 500 && win === 500 && loss === 500, 'rig roll: 0.5→natural, 1→win, 0→loss');
  }

  /* ---------- lobby ---------- */
  console.log('\n— lobby —');
  await wait(900);
  ok($$('.game-card').length === 8, 'lobby shows 8 game cards');
  const games = ['baccarat','blackjack','roulette','fivedraw','horse','bus','keno','plinko'];
  ok(games.every(id => w.Games[id] && w.Games[id].howto && w.Games[id].howto.length > 200), 'every game has a how-to-play');
  ok(games.every(id => w.Games[id].meta && w.Games[id].meta.name), 'every game has lobby metadata');
  ok(typeof bal() === 'number' && isFinite(bal()), 'balance starts as a finite number');

  /* ---------- how-to modal ---------- */
  console.log('\n— how-to-play —');
  await nav('#/g/baccarat');
  click('.howto-btn');
  await wait(50);
  ok($('.modal-backdrop') && $('.modal-body').textContent.includes('Objective'), 'how-to modal opens with rules');
  click('.modal-x');
  await wait(250);
  ok(!$('.modal-backdrop'), 'how-to modal closes');

  /* ---------- baccarat ---------- */
  console.log('\n— baccarat —');
  Store.setRig('baccarat', 1);
  await nav('#/g/baccarat');
  let b0 = bal();
  click('.bac-spot[data-side="player"]');
  click('#bac-deal');
  await wait(700);
  ok(bal() > b0, 'baccarat rig=1 → player bet wins (+' + (bal() - b0) + ')');
  Store.setRig('baccarat', 0);
  b0 = bal();
  click('.bac-spot[data-side="banker"]');
  click('#bac-deal');
  await wait(700);
  ok(bal() < b0, 'baccarat rig=0 → player bet loses');
  Store.setRig('baccarat', 0.5);

  /* ---------- blackjack ---------- */
  console.log('\n— blackjack —');
  Store.setRig('blackjack', 1);
  await nav('#/g/blackjack');
  b0 = bal();
  click('#bj-deal');
  await wait(30);
  click('#bj-stand');
  await wait(30);
  ok(banner() && banner().textContent.includes('won'), 'blackjack rig=1 → win');
  ok(bal() > b0, 'blackjack rig=1 → balance up');
  Store.setRig('blackjack', 0);
  b0 = bal();
  click('#bj-again');
  click('#bj-deal');
  await wait(30);
  click('#bj-stand');
  await wait(30);
  ok(banner() && banner().textContent.includes('lost'), 'blackjack rig=0 → loss');
  ok(bal() < b0, 'blackjack rig=0 → balance down');
  Store.setRig('blackjack', 0.5);
  b0 = bal();
  click('#bj-again');
  click('#bj-deal');
  await wait(30);
  click('#bj-stand');
  await wait(30);
  ok(/won|lost|Push/.test(banner().textContent), 'blackjack natural round resolves');

  /* ---------- roulette ---------- */
  console.log('\n— roulette —');
  Store.setRig('roulette', 1);
  await nav('#/g/roulette');
  b0 = bal();
  click('.rl-cell[data-id="red"]');
  click('#rl-spin');
  await wait(4800);
  ok(bal() > b0, 'roulette rig=1 → red bet wins (+' + (bal() - b0) + ')');
  Store.setRig('roulette', 0);
  b0 = bal();
  click('.rl-cell[data-id="red"]');
  click('#rl-spin');
  await wait(4800);
  ok(bal() < b0, 'roulette rig=0 → red bet loses');
  Store.setRig('roulette', 0.5);

  /* ---------- 5 card draw ---------- */
  console.log('\n— 5 card draw —');
  async function playDraw() {
    click('#fd-start');
    await wait(40);
    const bet1 = $('[data-bet="10"]');
    if (bet1) bet1.click();
    await wait(40);
    if ($('#fd-standpat')) { click('#fd-standpat'); await wait(40); }
    const bet2 = $('[data-bet="10"]');
    if (bet2) bet2.click();
    await wait(40);
  }
  Store.setRig('fivedraw', 1);
  await nav('#/g/fivedraw');
  b0 = bal();
  await playDraw();
  ok(banner() && /You win|Split/.test(banner().textContent), 'fivedraw rig=1 → player wins (or splits): ' + (banner() ? banner().textContent.slice(0, 60) : ''));
  ok(bal() >= b0, 'fivedraw rig=1 → balance up or flat');
  Store.setRig('fivedraw', 0);
  b0 = bal();
  await playDraw();
  ok(banner() && banner().textContent.includes('Big Mike wins'), 'fivedraw rig=0 → CPU wins');
  ok(bal() < b0, 'fivedraw rig=0 → balance down');
  Store.setRig('fivedraw', 0.5);

  /* ---------- horse ---------- */
  console.log('\n— horse betting (waits for the race) —');
  Store.setRig('horse', 1);
  await nav('#/g/horse');
  b0 = bal();
  click('.hr-horse[data-i="0"]');
  click('#hr-bet');
  await wait(9500);
  ok(banner() && banner().textContent.includes('🏆'), 'horse rig=1 → selected horse wins');
  ok(bal() > b0, 'horse rig=1 → payout above stake');
  Store.setRig('horse', 0);
  b0 = bal();
  click('.hr-horse[data-i="0"]');
  click('#hr-bet');
  await wait(9500);
  ok(banner() && !banner().textContent.includes('🏆'), 'horse rig=0 → selected horse loses');
  ok(bal() < b0, 'horse rig=0 → balance down');
  Store.setRig('horse', 0.5);

  /* ---------- ride the bus ---------- */
  console.log('\n— ride the bus —');
  Store.setRig('bus', 1);
  await nav('#/g/bus');
  b0 = bal();
  click('#bus-start');
  await wait(40);
  click('[data-g="red"]');
  await wait(40);
  ok($('#bus-cash'), 'bus rig=1 → correct guess offers cash out');
  const stakeBus = bal();
  click('#bus-cash');
  await wait(40);
  ok(bal() > stakeBus, 'bus cash out pays above stake');
  Store.setRig('bus', 0);
  b0 = bal();
  click('#bus-start');
  await wait(40);
  click('[data-g="red"]');
  await wait(40);
  ok(banner() && banner().textContent.includes('lose'), 'bus rig=0 → wrong guess loses stake');
  ok(bal() < b0, 'bus rig=0 → balance down');
  Store.setRig('bus', 0.5);

  /* ---------- keno ---------- */
  console.log('\n— keno —');
  Store.setRig('keno', 1);
  await nav('#/g/keno');
  b0 = bal();
  click('#keno-quick');
  click('#keno-go');
  await wait(2600);
  ok(banner() && banner().textContent.includes('hit'), 'keno rig=1 → hits scored');
  ok(bal() > b0, 'keno rig=1 → net win');
  Store.setRig('keno', 0);
  b0 = bal();
  click('#keno-quick');
  click('#keno-go');
  await wait(2600);
  ok(bal() < b0, 'keno rig=0 → net loss');
  Store.setRig('keno', 0.5);

  /* ---------- plinko ---------- */
  console.log('\n— plinko —');
  Store.setRig('plinko', 1);
  await nav('#/g/plinko');
  b0 = bal();
  click('#pl-drop');
  await wait(3500);
  ok(banner() && banner().textContent.includes('→'), 'plinko rig=1 → ball lands');
  ok(bal() > b0, 'plinko rig=1 → net win');
  Store.setRig('plinko', 0);
  b0 = bal();
  click('#pl-drop');
  await wait(3500);
  ok(bal() < b0, 'plinko rig=0 → net loss');
  Store.setRig('plinko', 0.5);

  /* ---------- admin ---------- */
  console.log('\n— admin panel —');
  await nav('#/admin');
  ok($('#adm-login-pass'), 'admin login screen appears');
  $('#adm-login-pass').value = 'wrong';
  click('#adm-login-btn');
  await wait(30);
  ok($('#adm-login-pass'), 'wrong password keeps login screen');
  $('#adm-login-pass').value = 'admin';
  click('#adm-login-btn');
  await wait(30);
  ok($$('[data-rig]').length === 8 && $$('[data-lock]').length === 8, 'admin shows rig sliders and locks for all 8 games');

  b0 = bal();
  $('#adm-give').value = '1234';
  click('#adm-give-btn');
  await wait(30);
  ok(Math.abs(bal() - (b0 + 1234)) < 0.01, 'admin gives currency');

  const lockCb = $('[data-lock="keno"]');
  lockCb.checked = true;
  lockCb.dispatchEvent(new w.Event('change', { bubbles: true }));
  await wait(30);
  ok(Store.locked('keno') === true, 'admin locks keno');
  await nav('#/g/keno');
  ok($('#view-keno').textContent.includes('locked by the admin'), 'locked game shows lock screen');
  await nav('#/admin');
  const unlockCb = $('[data-lock="keno"]');
  unlockCb.checked = false;
  unlockCb.dispatchEvent(new w.Event('change', { bubbles: true }));
  await wait(30);
  ok(Store.locked('keno') === false, 'admin unlocks keno');
  await nav('#/g/keno');
  ok($('#body-keno') && $('#body-keno').querySelector('.keno-grid'), 'unlocked game is playable again');

  const sl = $('[data-rig="plinko"]');
  sl.value = '1';
  sl.dispatchEvent(new w.Event('input', { bubbles: true }));
  await wait(30);
  ok(Store.rig('plinko') === 1, 'rig slider updates store');

  /* ---------- broken-balance faucet ---------- */
  console.log('\n— faucet —');
  w.sessionStorage.removeItem('cnm_faucet');
  Store.setBalance(0);
  await nav('#/');
  await wait(500);
  ok($('#faucet-btn'), 'broke player is offered free chips');
  if ($('#faucet-btn')) {
    click('#faucet-btn');
    await wait(30);
    ok(bal() === 500, 'faucet pays 500 chips');
  }

  console.log('\n========================');
  console.log('passed: ' + passed + '  failed: ' + failed);
  console.log('========================');
  dom.window.close();
  process.exit(failed ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });
