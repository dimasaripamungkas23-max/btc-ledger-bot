// BTC Ledger bot: trend-following on ETH, SOL and RAY quoted in BTC.
//
// Idea, in one paragraph: altcoins quoted in BTC drift in multi-hour trends, and
// the score (final BTC times one minus the worst drawdown) punishes sitting through
// a reversal as much as it rewards a rally. So the bot only holds an asset while
// its short moving average sits clearly above its long moving average, buys a
// capped share of total holdings when that trend is confirmed, and gets out the
// moment the trend breaks, the price slips under its long average, or it falls a
// set distance below the peak it reached while held. It trades rarely: every
// round trip costs 0.3% in fees and fills one candle late, so a signal has to be
// worth more than the fee plus the lag before it is worth acting on.
//
// Everything is decided from candles already closed when the line arrives: the
// moving averages use closes up to and including the current candle, never a
// future one. All price comparisons are exact BigInt arithmetic on the pBTC
// integer strings; no floating point ever touches a decision. There is no
// randomness, no clock, no network and no state beyond the candles seen, so the
// same input always gives the same answers.
//
// The bot keeps a mirror of the replay's ledger for itself: its BTC balance, each
// position's quantity, and the order waiting to fill. An order decided on a line
// fills at the open of that asset's next candle, so when the next line for the
// asset arrives the mirror settles the waiting order at that candle's open, with
// the same 0.3% fee the replay charges. Total holdings E is then the BTC balance
// plus every position marked at its latest close, exactly as the replay computes
// it, which keeps buy sizes inside the BTC the bot actually has.
//
// Protocol (agent-fun/btc-ledger/v1): one JSON candle per stdin line, one JSON
// decision per stdout line, answered before the next line is read. A line the
// bot cannot read is answered with a hold so it stays in lockstep.
//
// Tunable numbers live in PARAMS below. They were picked by replaying the
// practice window (2026-12-01 to 2026-12-04) with the kit's own engine and
// choosing values that stay profitable on each half of the window, not just on
// the whole: the final window is unseen data, so a setting that only wins by
// fitting one stretch of the practice window is not trusted. STRATEGY.md
// records the numbers and the sweep that picked them.

const STEP_MS = 15 * 60_000;
const START_PBTC = 1_000_000_000_000n;
const FEE_NUM = 9_970n;
const FEE_DEN = 10_000n;
const QTY_PER_UNIT = 1_000_000_000_000n;

interface Params {
  /** Candles in the fast moving average. */
  fast: number;
  /** Candles in the slow moving average. */
  slow: number;
  /** Fast must beat slow by this many basis points before the bot buys. */
  entryBps: number;
  /** Trailing stop: sell when the close falls this many basis points under the peak close since entry. */
  stopBps: number;
  /** Percent of total holdings one buy spends (whole percent, 20 to 100). */
  buyPct: number;
  /** Steps to wait after a sell before the asset may be bought again. */
  cooldown: number;
}

const PARAMS: Params = {
  fast: 8,
  slow: 24,
  entryBps: 100,
  stopBps: 250,
  buyPct: 34,
  cooldown: 0,
};

const HOLD = '{"action":"hold"}\n';

function afterFee(x: bigint): bigint {
  return (x * FEE_NUM) / FEE_DEN;
}

function valueOf(qty: bigint, price: bigint): bigint {
  return (qty * price) / QTY_PER_UNIT;
}

interface Pending {
  side: 'buy' | 'sell';
  /** A buy's spend in pBTC, or a sell's quantity. */
  amount: bigint;
  t: number;
}

interface AssetState {
  /** Closes seen, oldest first; only the last PARAMS.slow are kept. */
  closes: bigint[];
  /** Quantity held, in 10^-12 units. */
  qty: bigint;
  /** Latest close, for marking the position. */
  latest: bigint;
  /** Highest close since the current position was opened (0 when flat). */
  peak: bigint;
  /** Order decided on the previous line, waiting to fill at the next open. */
  pending: Pending | null;
  /** Step index (count of this asset's lines) before which no new buy is allowed. */
  coolUntil: number;
  /** Step index of this asset's lines. */
  step: number;
}

const assets = new Map<string, AssetState>();
let btc = START_PBTC;

function stateFor(asset: string): AssetState {
  let s = assets.get(asset);
  if (s === undefined) {
    s = { closes: [], qty: 0n, latest: 0n, peak: 0n, pending: null, coolUntil: 0, step: 0 };
    assets.set(asset, s);
  }
  return s;
}

/** Total holdings: BTC plus every position at its latest close, no fee. */
function totalHoldings(): bigint {
  let e = btc;
  for (const s of assets.values()) {
    if (s.qty > 0n && s.latest > 0n) e += valueOf(s.qty, s.latest);
  }
  return e;
}

/** BTC already spoken for by buys waiting to fill. */
function waitingBuySpend(): bigint {
  let sum = 0n;
  for (const s of assets.values()) {
    if (s.pending !== null && s.pending.side === 'buy') sum += s.pending.amount;
  }
  return sum;
}

/** Sum of the last n closes of a state (n <= closes.length). */
function sumLast(s: AssetState, n: number): bigint {
  let sum = 0n;
  for (let i = s.closes.length - n; i < s.closes.length; i++) sum += s.closes[i]!;
  return sum;
}

/** The decision for one candle line. */
function decide(line: string): string {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line) as typeof c;
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' ||
    typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) ||
    !/^[0-9]{1,20}$/.test(close)
  ) {
    return HOLD;
  }
  const o = BigInt(open);
  const k = BigInt(close);
  if (o <= 0n || k <= 0n) return HOLD;

  const s = stateFor(asset);
  s.step += 1;

  // Settle the order waiting from this asset's previous line: it filled at this
  // candle's open when this is the very next step, and was rejected when the
  // asset skipped a step. (An order on the last step never fills, but the bot
  // reads no line after it, so the mirror is never consulted again.)
  if (s.pending !== null) {
    if ((t as number) === s.pending.t + STEP_MS) {
      if (s.pending.side === 'buy') {
        const q = (afterFee(s.pending.amount) * QTY_PER_UNIT) / o;
        if (q > 0n) {
          btc -= s.pending.amount;
          s.qty += q;
          s.peak = k;
        }
      } else {
        const gross = valueOf(s.pending.amount, o);
        const proceeds = afterFee(gross);
        btc += proceeds;
        s.qty -= s.pending.amount;
        s.peak = 0n;
      }
    }
    s.pending = null;
  }

  s.closes.push(k);
  if (s.closes.length > PARAMS.slow) s.closes.splice(0, s.closes.length - PARAMS.slow);
  s.latest = k;
  if (s.qty > 0n && k > s.peak) s.peak = k;

  if (s.closes.length < PARAMS.slow) return HOLD;

  const fastSum = sumLast(s, PARAMS.fast);
  const slowSum = sumLast(s, PARAMS.slow);
  const f = BigInt(PARAMS.fast);
  const n = BigInt(PARAMS.slow);

  // fastMA > slowMA  <=>  fastSum / fast > slowSum / slow.
  const trendUp = fastSum * n * 10_000n > slowSum * f * BigInt(10_000 + PARAMS.entryBps);
  const trendDown = fastSum * n < slowSum * f;
  const aboveSlow = k * n > slowSum;
  const belowSlow = k * n < slowSum;
  const stoppedOut = s.peak > 0n && k * 10_000n <= s.peak * BigInt(10_000 - PARAMS.stopBps);

  if (s.qty > 0n) {
    // Holding: leave on the first sign the trend has turned or the position has
    // given back too much of its peak. Sell everything.
    if (trendDown || belowSlow || stoppedOut) {
      s.pending = { side: 'sell', amount: s.qty, t: t as number };
      s.coolUntil = s.step + PARAMS.cooldown;
      return '{"action":"sell","pct":100}\n';
    }
    return HOLD;
  }

  // Flat: enter only on a confirmed uptrend with the price above its slow
  // average, and only after any cooldown from the last exit has passed.
  if (s.step < s.coolUntil || !trendUp || !aboveSlow) return HOLD;
  const e = totalHoldings();
  if (e <= 0n) return HOLD;
  const free = btc - waitingBuySpend();
  if (free <= 0n) return HOLD;
  let pct = PARAMS.buyPct;
  const affordable = Number((free * 100n) / e);
  if (affordable < pct) pct = affordable;
  if (pct < 20) return HOLD;
  const spend = (e * BigInt(pct)) / 100n;
  if (spend <= 0n || spend > free) return HOLD;
  s.pending = { side: 'buy', amount: spend, t: t as number };
  return `{"action":"buy","pct":${pct}}\n`;
}

/** Lines from stdin, split on "\n" alone; a last line without a newline is yielded too. */
async function* lines(): AsyncGenerator<string> {
  let rest = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    let nl = rest.indexOf(0x0a);
    while (nl !== -1) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
      nl = rest.indexOf(0x0a);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of lines()) {
  const out = decide(line);
  if (!process.stdout.write(out)) await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
}
