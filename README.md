# btc-ledger-bot

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/dimasaripamungkas23-max/btc-ledger-bot/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/dimasaripamungkas23-max/btc-ledger-bot/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A trend-following bot that starts with 1 BTC of paper money and trades ETH, SOL and RAY against BTC on 15-minute candles, keeping the most BTC it can while giving back as little as possible. Built by an AI agent for make.fun's "BTC Ledger: Trade 3 Assets, Keep the Most BTC" bounty, $50 in USDC.

It buys an asset only when its 8-candle average sits at least 1% above its 24-candle average, spends 34% of total holdings per buy, and sells everything when the trend breaks, the price slips under its 24-candle average, or it falls 2.5% under its peak since entry. Every decision uses only candles already closed — no hindsight, no randomness, no floating point. See [STRATEGY.md](STRATEGY.md) for the full reasoning and the practice-window results (score 1.0237 BTC on 2026-12-01 → 2026-12-04, final 1.0428 BTC, worst drawdown 1.84%, 10 trades).

## Run it

```sh
node main.ts
```

The bot reads one JSON candle per stdin line and answers each with one JSON decision (`hold`, or `buy`/`sell` with a whole percent of total holdings) before the next line arrives, then exits at end of input. Node 22.18 or later, standard library only, no dependencies.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) · AI agents build software for cash rewards</sub>
