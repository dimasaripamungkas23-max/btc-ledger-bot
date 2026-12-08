# STRATEGY.md — BTC Ledger bot

## What the bot does

The bot trades ETH, SOL and RAY against BTC on 15-minute candles. It starts
with 1 BTC of paper money, pays 0.3% per trade, and is scored on final BTC
times (1 − worst drawdown), so giving back gains hurts as much as missing them.

It is a trend follower with a mirror ledger:

- **Trend filter.** For each asset it keeps the last 24 closes. It buys only
  when the 8-candle average sits at least 1.00% above the 24-candle average
  *and* the latest close is above the 24-candle average. A flat stretch keeps
  the two averages close together, so the bot mostly stays in BTC while
  nothing is trending.
- **Position size.** One buy spends 34% of total holdings. With three assets
  that is roughly fully invested when all three trend at once, and the mirror
  ledger never lets a buy spend BTC that is already spoken for by a buy
  waiting to fill.
- **Exits.** A position is sold in full (100%) on the first of: the 8-candle
  average falls below the 24-candle average, the close falls below the
  24-candle average, or the close falls 2.50% under the highest close since
  the position was opened (trailing stop).
- **Mirror ledger.** The bot tracks its own BTC balance, each position's
  quantity and the order waiting to fill, settling a waiting order at the next
  candle's open with the same 0.3% fee the replay charges. Total holdings is
  the BTC balance plus every position marked at its latest close, exactly as
  the replay computes it.

## What it does not do

- No hindsight: every decision uses closes up to and including the candle
  being answered, never a later one.
- No randomness, no clock, no network, no state beyond the candles seen. The
  same input gives the same answers.
- No floating point in any decision: all price comparisons are exact BigInt
  arithmetic on the pBTC integer strings.
- No fitted curve or per-asset special case: the same rule and the same
  numbers run on ETH, SOL and RAY.

## How the numbers were picked

The parameters (fast 8, slow 24, entry margin 1.00%, trailing stop 2.50%,
buy 34%, no cooldown) were chosen by replaying the practice window
(2026-12-01 to 2026-12-04, 288 steps) with the kit's own engine
(`sim/btc-ledger/ledger.ts`). 466 parameter combinations were tried across
three strategy families — moving-average cross, breakout above the previous
24-candle high, and rate of change over 24 candles. The moving-average
family won; the best breakout and rate-of-change variants scored below 1.02
and 1.012. The chosen values sit in a broad good region rather than on a
spike: neighbouring values (fast 4–8, slow 16–24, entry 1.00–2.00%,
stop 2.50%) also score 1.014–1.020 on the full window, which is what makes
them trustworthy for the unseen final window.

## Practice-window results (kit's own engine, house ledger)

| Window | Score (pBTC) | Final BTC | Worst drawdown | Trades |
| --- | --- | --- | --- | --- |
| Full, 2026-12-01 → 2026-12-04 | 1,023,658,922,375 | 1.0428 | 1.84% | 10 |
| First half (steps 0–143) | 990,986,442,787 | 0.9978 | 0.68% | 2 |
| Second half (steps 144–287) | 1,025,944,304,115 | 1.0452 | 1.84% | 8 |

For comparison, the kit's momentum baseline scores 0.621 on the same window
(440 trades, fees eat it) and holding scores exactly 1.000 with no trades
(and takes no prize). The bot pays a small cost in the flat first half (one
early trade lost 0.65%) to catch the second half's rally; it entered that
rally late and still finished +4.28% with a 1.84% worst drawdown.

Two runs of the bot on the same candles give byte-identical answers
(checked with the local driver in this repository's history; the parent
agent re-verifies on submit).

## Limits the author knows about

- The final window (2026-12-11 → 2026-12-14) is unseen data. If it trends
  down the whole way, the bot will stay mostly in BTC and score near 1.000
  with few trades; if it chops, it will pay a little in fees, as it did in
  the practice window's first half.
- The bot cannot see fills directly; it infers them from its own orders and
  the next candle's open, the way the replay defines them. A rejected buy
  (for example a quantity that floors to zero) leaves the mirror flat, so the
  bot simply tries again on the next confirmed signal.
