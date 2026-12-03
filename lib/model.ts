// The token radar's model: one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and adds
// every other pre-token protocol the watchlist's own rule would keep, at any size: the early rows
// the radar exists to find. A protocol is pre-token when its record carries no token (no market
// cap, no CoinGecko id, no symbol). A wrapped, staked or bridged product of a token that already
// trades is not a launch still to come, so the board applies the watchlist's exclusion rule to
// every row, not only to the floor: no exchange, no Bridge / Canonical Bridge / Liquid Staking /
// Liquid Restaking / Restaked BTC category, no name ending in a version marker, no whole word
// wrapped, staked or staking in the name, and no name beginning with an exchange's name. The
// snapshot's live-token protocols are kept apart and shown with the market's own values, never
// mixed into the ranked board.
//
// Implied value follows only from the snapshot's own figures, through four multipliers the
// dashboard states and the page recomputes for every row, on the TVL the size cap counts:
//
//   counted    = min(tvl_usd, SIZE_CAP)
//   base       = counted x BASE_MULTIPLE
//   growth     = clamp(change_7d, -60, 120) per cent
//   growthMult = 1 + (growth / 100) x GROWTH_WEIGHT
//   maturity   = a peak at two years with no token: 0.60 at launch, 1.00 at 730 days,
//                then fading to 0.75 by 1825 days and flat after (age_days unknown: 365)
//   breadth    = 1 + 0.03 x min(chains - 1, 10)           (one chain: 1.00, eleven or more: 1.30)
//   implied    = max(1, round(base x growthMult x maturity x breadth))
//
// The size cap is what stops the board being a TVL table: without it the largest protocol's
// TVL is 5.37x the sixth-largest's, while the four multipliers together can swing a row by
// at most 4.95x — so rank 1 is decided by size before the model runs, and no growth print,
// age or chain count can ever dislodge it. The cap is a modeling choice, not a line the
// distribution draws: counted TVL stops at the 95th percentile of TVL across the board's
// protocols ($292,506,628 on this snapshot; the median board protocol holds $22.6M, the
// largest $2,757,585,593, 122x the median). The percentile is chosen; the dollar figure
// is the snapshot's own, recomputed live from whatever snapshot the model is handed,
// never a round number chosen in advance. Above the cap the ten largest protocols all
// count at the same figure, so size stops adding launch value and growth, maturity and
// breadth decide instead. Below the cap nothing changes: size counts in full.
// The board's answer does not hinge on the exact percentile: the leader is the same
// protocol for any cap from $12.5M to $557.1M, and the top five are the same five for
// any cap from $166M to $344M.
//
// The base multiple is not asserted: it is the snapshot's own median market-cap-to-TVL ratio
// across its live-token protocols (129 with a nonzero market cap and TVL, median 0.205,
// p25 0.044, p75 1.043 on this snapshot) — the multiple the market already pays for a token
// that trades. calibrateBase recomputes it from whatever snapshot it is handed, so the number
// the dashboard states is the snapshot's own, never a round number chosen in advance.
//
// Maturity has a direction because a launch is worth most when it is both credible and still
// to come: a protocol that has run one to two years with no token has proven demand and built
// TVL while keeping its launch ahead of it. Younger than that the launch is less proven;
// older than about two years the market increasingly reads "no token" as a deliberate choice
// or a launch that will never come, so the premium fades — but it does not vanish, because
// the option is still open, hence the 0.75 floor after five years. An unknown age scores as
// 365 days (maturity 0.80), the middle of the rise, neither young nor peaked.
//
// TVL is the size of the launch, seven-day growth is its direction, age with no token is how
// long the protocol has run without issuing one, and the chain count is how widely it already
// reaches. No protocol name is ever special-cased: the same function scores every row.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them and the sandbox may change them. */
export interface ModelConstants {
  base_multiple: number;
  size_cap_usd: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_peak_days: number;
  maturity_peak: number;
  maturity_decay_days: number;
  maturity_decay_to: number;
  unknown_age_days: number;
  breadth_per_chain: number;
  breadth_max_chains: number;
}

export const MODEL: ModelConstants = {
  base_multiple: 0.205,
  size_cap_usd: 292_506_628,
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_peak_days: 730,
  maturity_peak: 1.0,
  maturity_decay_days: 1825,
  maturity_decay_to: 0.75,
  unknown_age_days: 365,
  breadth_per_chain: 0.03,
  breadth_max_chains: 10,
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-5';

/** The base multiple the snapshot's own live-token protocols imply, with the spread behind it. */
export interface Calibration {
  base_multiple: number;
  live_protocols: number;
  p25: number;
  median: number;
  p75: number;
}

/**
 * The base multiple, derived from the snapshot itself: the median market-cap-to-TVL ratio
 * across the snapshot's live-token protocols that carry a nonzero market cap and a TVL. The
 * median is the robust centre of a spread that runs from 0.044 at p25 to 1.043 at p75 on
 * this snapshot (129 protocols), so the multiple is the market's own, not an asserted round
 * number. Protocols with a zero market cap carry no ratio and are left out; the one negative
 * market cap in this snapshot (autofinance, -$1, a rounding artefact) sits below the median
 * and does not move it. With fewer than ten live protocols the median is too thin to trust
 * and the fallback is the sealed snapshot's own derived median, MODEL.base_multiple.
 */
export function calibrateBase(snapshot: Snapshot): Calibration {
  const ratios = snapshot.protocols
    .filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd !== 0 && p.tvl_usd > 0)
    .map((p) => p.mcap_usd! / p.tvl_usd)
    .sort((a, b) => a - b);
  const n = ratios.length;
  const round3 = (x: number): number => Math.round(x * 1000) / 1000;
  if (n === 0) {
    return { base_multiple: MODEL.base_multiple, live_protocols: 0, p25: MODEL.base_multiple, median: MODEL.base_multiple, p75: MODEL.base_multiple };
  }
  const at = (q: number): number => ratios[Math.min(n - 1, Math.floor(q * (n - 1)))]!;
  const median = n % 2 === 1 ? ratios[(n - 1) / 2]! : (ratios[n / 2 - 1]! + ratios[n / 2]!) / 2;
  const base = n >= 10 ? round3(median) : MODEL.base_multiple;
  return { base_multiple: base, live_protocols: n, p25: round3(at(0.25)), median: round3(median), p75: round3(at(0.75)) };
}

/** The size cap as computed from the board's TVL distribution, with the numbers behind it. */
export interface SizeCap {
  cap_usd: number;
  percentile: number;
  board_protocols: number;
  capped_rows: number;
  max_tvl_usd: number;
}

/**
 * The size cap: the 95th percentile of TVL across the board's protocols (nearest-rank,
 * the same method calibrateBase uses for its quartiles). The percentile is a modeling
 * choice, stated openly — it is not a break the distribution itself draws: the board's
 * TVLs run smoothly through it. On this snapshot ten of 198 rows sit above it, and the
 * largest TVL is 122x the median board protocol's. Above the cap, size stops adding
 * launch value and the multipliers decide; below it, size counts in full. The cap is
 * recomputed from whatever snapshot it is handed, so the dollar figure the dashboard
 * states is the snapshot's own, never a round number chosen in advance. With fewer than
 * two board rows there is no distribution to read and the fallback is the sealed
 * snapshot's own derived cap, MODEL.size_cap_usd.
 */
export function calibrateSizeCap(snapshot: Snapshot, model: ModelConstants): SizeCap {
  const chosen = chosenProtocols(snapshot);
  const tvls = [...chosen.values()].map((p) => p.tvl_usd).sort((a, b) => a - b);
  const n = tvls.length;
  const maxTvl = n > 0 ? tvls[n - 1]! : 0;
  if (n < 2 || maxTvl <= 0) {
    return { cap_usd: MODEL.size_cap_usd, percentile: 0.95, board_protocols: n, capped_rows: 0, max_tvl_usd: maxTvl };
  }
  const cap = tvls[Math.min(n - 1, Math.floor(0.95 * (n - 1)))]!;
  const capped = tvls.filter((v) => v > cap).length;
  return { cap_usd: cap, percentile: 0.95, board_protocols: n, capped_rows: capped, max_tvl_usd: maxTvl };
}

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  model: {
    base_multiple: number;
    size_tvl_usd: number;
    size_capped: boolean;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    breadth_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with farm plans generated in the page. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  breadth_multiplier: number;
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  calibration: Calibration;
  size_cap: SizeCap;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/**
 * The maturity multiplier for an age in days: 0.60 at launch, rising linearly to 1.00 at two
 * years (730 days), then fading linearly to 0.75 by five years (1825 days) and flat after.
 * A launch is worth most when it is both credible and still to come; past two years the
 * market increasingly reads "no token" as a choice, so the premium fades but never vanishes.
 */
export function maturityMultiplier(ageDays: number, model: ModelConstants): number {
  const age = Math.max(0, ageDays);
  if (age <= model.maturity_peak_days) {
    return model.maturity_floor + (age / model.maturity_peak_days) * (model.maturity_peak - model.maturity_floor);
  }
  if (age >= model.maturity_decay_days) return model.maturity_decay_to;
  const t = (age - model.maturity_peak_days) / (model.maturity_decay_days - model.maturity_peak_days);
  return model.maturity_peak + t * (model.maturity_decay_to - model.maturity_peak);
}

/** The four multipliers and the implied value one protocol gets under `model`. TVL counts only
 * up to the size cap: above it the counted TVL is the cap, so growth, maturity and breadth —
 * not size — decide among the giants. */
export function impliedValue(protocol: SnapshotProtocol, asOf: string, model: ModelConstants): { implied: number; growthPct: number; growthMult: number; maturityMult: number; breadthMult: number; age: number | null; sizeTvl: number; sizeCapped: boolean } {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = maturityMultiplier(ageForModel, model);
  const extraChains = Math.min(Math.max(protocol.chains.length - 1, 0), model.breadth_max_chains);
  const breadthMult = 1 + extraChains * model.breadth_per_chain;
  const sizeTvl = Math.min(protocol.tvl_usd, model.size_cap_usd);
  const sizeCapped = protocol.tvl_usd > model.size_cap_usd;
  const base = sizeTvl * model.base_multiple;
  const implied = Math.max(1, Math.round(base * growthMult * maturityMult * breadthMult));
  return { implied, growthPct, growthMult, maturityMult, breadthMult, age, sizeTvl, sizeCapped };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** A whole word wrapped, staked or staking anywhere in the name. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/** The categories the watchlist rule treats as a product of a token that already trades. */
export const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** The exchange names the watchlist rule treats as the start of an exchange product's name. */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/**
 * Whether a protocol is one the board may rank: pre-token, and not a wrapped, staked or bridged
 * product of a token that already trades, by the watchlist's own rule applied at every size.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIX.test(p.name)) return false;
  return true;
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, before scoring: the watchlist floor plus every other pre-token protocol the watchlist's own rule would keep. */
function chosenProtocols(snapshot: Snapshot): Map<string, SnapshotProtocol> {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries (it cannot, but
  // the board's coverage is the gate's row and is never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: every other pre-token protocol the watchlist's own rule would keep, at any
  // size, by TVL. Never a replacement for a watchlist row: a chosen protocol stays chosen.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  for (const p of early) chosen.set(p.slug, p);
  return chosen;
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const watch = new Set(snapshot.watchlist);
  const chosen = chosenProtocols(snapshot);

  const scored = [...chosen.values()].map((p) => {
    const { implied, growthPct, growthMult, maturityMult, breadthMult, age, sizeTvl, sizeCapped } = impliedValue(p, snapshot.as_of, model);
    return { p, implied, growthPct, growthMult, maturityMult, breadthMult, age, sizeTvl, sizeCapped };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    watchlist: watch.has(s.p.slug),
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      base_multiple: model.base_multiple,
      size_tvl_usd: s.sizeTvl,
      size_capped: s.sizeCapped,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      breadth_multiplier: round4(s.breadthMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** What one transaction costs on a chain, from the chain the protocol names first. */
export function gasFor(chain: string): string {
  const c = chain.toLowerCase();
  if (c === 'ethereum') return '$8 to $20 of gas per transaction';
  if (c === 'solana') return 'about $0.05 of gas per transaction';
  if (c === 'bitcoin') return 'about $2 of gas per transaction';
  if (['arbitrum', 'optimism', 'base', 'polygon', 'binance', 'avalanche', 'blast', 'mode', 'linea', 'scroll', 'zksync', 'mantle', 'ink', 'unichain', 'world chain', 'celo', 'gnosis'].includes(c)) return 'under $1 of gas per transaction';
  return 'about $2 of gas per transaction';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's one action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and borrow a small amount against it, then repay the borrow.`;
  if (c.includes('dex') || c.includes('leveraged farm') || c.includes('liquidity manager')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('yield aggregator') || c.includes('yield')) return `Deposit $${capital} of USDC into ${name}'s highest-TVL vault on ${chain} and keep the shares.`;
  if (c.includes('bridge') || c.includes('cross chain')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis') || c.includes('options')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedged position.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}, then settle it.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield-bearing asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active.`;
  if (c.includes('chain')) return `Bridge $${capital} of USDC onto ${chain} through ${name} and use its flagship app once.`;
  if (c.includes('payment') || c.includes('card')) return `Spend $${capital} through ${name} on ${chain} and keep the receipt.`;
  if (c.includes('index')) return `Buy $${capital} of the ${name} index on ${chain} and hold it.`;
  if (c.includes('governance')) return `Deposit $${capital} into ${name} on ${chain} and vote on one live proposal.`;
  if (c.includes('otc')) return `Place one $${capital} quote request on ${name} and settle it on ${chain}.`;
  if (c.includes('farm')) return `Deposit $${capital} into ${name}'s main farm on ${chain} and keep the position open.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** The protocol's kind, from its category, in the same order actionFor reads the category. */
function kindOf(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'lending';
  if (c.includes('dex') || c.includes('leveraged farm') || c.includes('liquidity manager')) return 'dex';
  if (c.includes('yield aggregator') || c.includes('yield')) return 'yield';
  if (c.includes('bridge') || c.includes('cross chain')) return 'bridge';
  if (c.includes('staking') || c.includes('restak')) return 'staking';
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis') || c.includes('options')) return 'perps';
  if (c.includes('prediction')) return 'prediction';
  if (c.includes('curator') || c.includes('allocator')) return 'curator';
  if (c.includes('stable')) return 'stable';
  if (c.includes('rwa')) return 'rwa';
  if (c.includes('insurance')) return 'insurance';
  if (c.includes('chain')) return 'chain';
  if (c.includes('payment') || c.includes('card')) return 'payment';
  if (c.includes('index')) return 'index';
  if (c.includes('governance')) return 'governance';
  if (c.includes('otc')) return 'otc';
  if (c.includes('farm')) return 'farm';
  return 'other';
}

/** The weekly qualifying action, by kind: a lending position is worked differently from a perp, a vote or a bridge. */
function weeklyActionFor(p: SnapshotProtocol, kind: string, chain: string): string {
  const name = p.name;
  if (kind === 'lending') return `Supply a little more USDC to ${name} or repay and re-borrow a small amount, alternating the action each week.`;
  if (kind === 'dex') return `Swap a small amount through ${name}'s main pool or add a little liquidity, alternating each week.`;
  if (kind === 'yield') return `Harvest any yield ${name} paid out and deposit it back into the same vault.`;
  if (kind === 'bridge') return `Use the funds you bridged through ${name} in its app once — a swap, a deposit or a vote — rather than bridging back and forth.`;
  if (kind === 'staking') return `Restake any staking rewards ${name} paid out, or add a small amount to the stake.`;
  if (kind === 'perps') return `Open and close one small hedged position on ${name}, keeping the margin well above liquidation.`;
  if (kind === 'prediction') return `Place one small position on a new ${name} market and settle the market that just closed.`;
  if (kind === 'curator') return `Check ${name}'s vault allocation for the week and add a small deposit when a new allocation opens.`;
  if (kind === 'stable') return `Mint or deposit a small amount of the stable asset through ${name} and hold it.`;
  if (kind === 'rwa') return `Check the yield ${name}'s asset accrued for the week and add a small mint if the program rewards it.`;
  if (kind === 'insurance') return `Check that the cover from ${name} is still active and renew it before it lapses.`;
  if (kind === 'chain') return `Use ${name}'s flagship app on ${chain} once — a swap, a deposit or a vote.`;
  if (kind === 'payment') return `Spend a small amount through ${name} and keep the receipt.`;
  if (kind === 'index') return `Check ${name}'s rebalance for the week and hold through it.`;
  if (kind === 'governance') return `Vote on one live ${name} proposal, or join the forum discussion for the next one.`;
  if (kind === 'otc') return `Check ${name}'s desk for a quote only when you genuinely need to trade; otherwise hold and watch its announcements.`;
  if (kind === 'farm') return `Harvest ${name}'s farm rewards and re-deposit them into the main farm.`;
  return `Make one qualifying action each week, such as a deposit, a swap or a vote, and vary the action.`;
}

/**
 * The weekly rewards check, by kind. No protocol is assumed to publish a points page: where
 * points programs are the norm the step checks for one and falls back to the announcements
 * page when there is none; where they are not, it checks the announcements page and records
 * the absence; governance checks the forum instead.
 */
function pointsCheckFor(p: SnapshotProtocol, kind: string): string {
  const name = p.name;
  if (['lending', 'dex', 'yield', 'bridge', 'staking', 'perps', 'prediction', 'curator', 'farm', 'chain'].includes(kind)) {
    return `If ${name} publishes a points or rewards page, open it once a week and record any points balance, multiplier or task change; if it publishes none, check its announcements page instead and record that it has no program yet.`;
  }
  if (kind === 'governance') return `Check ${name}'s governance forum once a week and vote on any live proposal, recording the proposal and your vote.`;
  return `Check ${name}'s own announcements page once a week for a rewards, points or quest program; if it publishes none, record that it has none yet and keep the position — the absence is part of the record.`;
}

/** What the hold has to watch, by kind: an unbonding period, a liquidation level, a borrow rate. */
function holdTailFor(kind: string): string {
  if (kind === 'staking') return ` Note the unbonding period before you plan an exit.`;
  if (kind === 'perps') return ` Keep the margin above the liquidation level while you hold.`;
  if (kind === 'lending') return ` Repay the borrow first if borrow rates spike.`;
  if (kind === 'dex') return ` Watch the pool's price range and re-center only if it drifts out.`;
  if (kind === 'prediction') return ` Settle each market before its expiry; do not leave a position open past it.`;
  if (kind === 'yield' || kind === 'curator' || kind === 'farm') return ` Let the yield compound rather than withdrawing it early.`;
  return ``;
}

/** The exit, by kind: repaying a borrow, removing liquidity, waiting out an unbonding period. */
function exitFor(p: SnapshotProtocol, kind: string): string {
  const name = p.name;
  const claim = `claiming only from the link the protocol's own page publishes, never from a message or ad`;
  if (kind === 'lending') return `Repay the borrow on ${name}, then withdraw the supply, ${claim}, then log every transaction.`;
  if (kind === 'dex') return `Remove the liquidity from ${name}'s pool, ${claim}, then log every transaction.`;
  if (kind === 'staking') return `Unstake through ${name}'s own page, wait out the unbonding period, then withdraw, ${claim}.`;
  if (kind === 'perps') return `Close the position on ${name} and withdraw the margin, ${claim}, then log every transaction.`;
  if (kind === 'yield' || kind === 'curator' || kind === 'farm') return `Withdraw the vault shares from ${name}, ${claim}, then log every transaction.`;
  if (kind === 'bridge') return `Bridge the funds back through ${name} only when you are done farming, ${claim}.`;
  if (kind === 'prediction') return `Settle or close the open market position on ${name}, then withdraw, ${claim}.`;
  if (kind === 'governance') return `Withdraw the deposit from ${name} after the vote closes, ${claim}.`;
  if (kind === 'stable') return `Redeem or withdraw the stable asset through ${name}, ${claim}, then log every transaction.`;
  if (kind === 'rwa') return `Redeem ${name}'s yield-bearing asset through its own page, ${claim}, then log every transaction.`;
  if (kind === 'insurance') return `Let the cover from ${name} lapse or cancel it through its own page, ${claim}.`;
  if (kind === 'payment') return `Stop spending through ${name} and withdraw any balance, ${claim}.`;
  if (kind === 'index') return `Sell the ${name} index position through its own page, ${claim}.`;
  if (kind === 'otc') return `Settle any open quote on ${name} through its own page, ${claim}.`;
  if (kind === 'chain') return `Withdraw from ${name}'s flagship app, ${claim}, then log every transaction.`;
  return `Before you withdraw, claim only from the link the protocol's own page publishes, never from a message or ad, then log every transaction and unwind the position.`;
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time. The plan is derived
 * from the protocol's own record (category, chains, TVL, age), never from a hand-written list of
 * names. Gas follows the first chain named; capital follows TVL; the hold follows age; the weekly
 * action, the rewards check, the hold note and the exit all follow the category — and no step
 * assumes every protocol publishes a points page.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasFor(chain);
  const action = actionFor(p, capital, chain);
  const kind = kindOf(p);
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: 'nothing but the wallet',
      time: '5 minutes',
    },
    {
      text: `Move $${capital} of USDC to ${chain} for ${p.name}, using the bridge or exchange you already trust.`,
      cost: gas,
      time: '10 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital and ${gas}`,
      time: '15 minutes to set up',
    },
    {
      text: weeklyActionFor(p, kind, chain),
      cost: `${gas} a week`,
      time: '10 minutes a week',
    },
    {
      text: pointsCheckFor(p, kind),
      cost: 'no fee to check',
      time: '5 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.${holdTailFor(kind)}`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: exitFor(p, kind),
      cost: 'no fee to claim, and never pay to claim',
      time: '15 minutes',
    },
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js, with the farm plan generated in the page. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    watchlist: row.watchlist,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    breadth_multiplier: row.model.breadth_multiplier,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const calibration = calibrateBase(snapshot);
  const sizeCap = calibrateSizeCap(snapshot, model);
  // The filed board runs on the snapshot's own derived base and size cap; an explicitly passed
  // model is honoured as given (the dashboard sandbox passes one). On the sealed snapshot the
  // derived base is 0.205 and the derived cap is $292,506,628, the same numbers MODEL carries
  // as its fallbacks.
  const effective: ModelConstants = model === MODEL ? { ...MODEL, base_multiple: calibration.base_multiple, size_cap_usd: sizeCap.cap_usd } : model;
  const board = buildBoard(snapshot, effective);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !r.watchlist).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model: effective,
    model_version: MODEL_VERSION,
    calibration,
    size_cap: sizeCap,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
