# 🎲 Casino No Money

A browser casino where **every chip is fake** — pure HTML/CSS/JavaScript, no build step, no frameworks.

**Play it live:** https://semalewijnse2014-prog.github.io/casino_no_money/

## Games (8)

| Game | Players | Notes |
|---|---|---|
| 🃏 **Baccarat** | You vs Banker | Player 1:1, Banker 0.95:1 (5% comm.), Tie 8:1, 8-deck shoe, third-card tableau rules. 3 CPU guests bet for show. |
| 🂡 **Blackjack** | You + 2 CPUs vs Dealer | 6-deck shoe, dealer stands on all 17s, blackjack pays 3:2, double, one split. CPUs play basic strategy on the same shoe. |
| 🎡 **Roulette** | You vs wheel | **European single zero** (2.7% edge). Straight numbers 35:1, columns/dozens 2:1, red/black/odd/even/1-18/19-36 1:1. Animated wheel. |
| 🎴 **5 Card Draw** | You vs CPU · Big Mike | Ante, one bet per round (no re-raises), draw up to 5 cards, second betting round, showdown. Mike folds/calls/keeps based on hand strength. |
| 🏇 **Horse Betting** | 6 runners | Decimal odds with a ~10% margin, animated race, win bets only. |
| 🚌 **Ride the Bus** | Solo | Guess colour / higher-lower / suit to climb from the back of the bus to the driver's seat; cash out with your multiplier any time. |
| 🎱 **Keno** | Solo | Pick up to 10 of 80, 20 balls drawn. Paytable generated per pick count at ~90% RTP. |
| 🔻 **Plinko** | Solo | 10 peg rows, 11 slots, three risk levels (low/medium/high, ~95% RTP). Edge slots pay up to 50×. |

Every game has a **❓ How to play** button with full rules, odds and strategy notes.

## Admin panel ⚙

Open **Admin** in the footer → default password: **`admin`** (changeable in the panel).

- **🔒 Lock / unlock games** — locked games show a lock screen and can't be played.
- **💰 Give currency** — add chips instantly (or set the balance).
- **🎲 Rig winchances (0 → 1)** — per-game slider:
  - **0.50 = fair** — normal game odds (default).
  - **Above 0.50** — player-favoured: e.g. `0.75` forces a win 50% of rounds, otherwise natural play.
  - **Below 0.50** — house-favoured: e.g. `0.25` forces a loss 50% of rounds.
  - **0** = the player can never win · **1** = the player always wins.
- Stats per game, password change, full data reset.

The rig works by *constructing* the round's outcome (stacking the blackjack shoe, choosing the roulette number from the winning set, building the keno draw, steering the plinko ball, forcing the bus card, fixing the horse finish order…).

## Currency

Chips are **fake and worthless**. Balance starts at 1 000 and is stored in `localStorage`. If you go broke, a free 500-chip refill appears — or ask the admin.

## Run locally

```bash
# any static server works:
python3 -m http.server 8000
# then open http://localhost:8000
```

## Tests

```bash
npm install        # dev-only: jsdom
npm test           # boots the casino in jsdom and plays every game
```

The smoke test verifies: hand evaluators, baccarat dealing, keno paytable EV, the rig engine at 0/1, every game's full round loop, rig=1 → win and rig=0 → loss per game, admin login/lock/rig/give, and the broke-player faucet.

## Structure

```
index.html            SPA shell (lobby, game views, admin)
css/style.css         full theme
js/core.js            storage, rigging engine, shared UI, cards, router
js/games/*.js         one file per game
js/admin.js           admin panel
js/main.js            boot + lobby
test/smoke.js         jsdom end-to-end tests
```
