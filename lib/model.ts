// Token Launch Radar — the value model.
//
// One sealed DefiLlama snapshot in, one ranked board out. The board covers
// every slug on the snapshot's watchlist and adds the strongest pre-token
// protocols below the floor: the early finds a radar exists for. Protocols
// that record a token are never ranked; they are shown apart, at the
// market's own values, and they calibrate the model.
//
// The implied value is a launch-value claim built only from the snapshot's
// own figures:
//
//   implied = TVL x category multiple x growth factor x maturity factor
//             x breadth factor        (rounded to whole dollars)
//
// - Category multiple: the median market-cap/TVL ratio of the protocols in
//   the same DefiLlama category whose token already trades. A category with
//   fewer than four traded members is shrunk toward the global median, so a
//   thin category cannot produce a wild multiple; a category with none, or
//   a protocol with no category, takes the global median outright. Every
//   multiple is capped at 3: past that, TVL is no longer what the market is
//   pricing (a prediction market's traded peers sit near 80x TVL, because
//   their value rides on volume the snapshot does not carry), and an
//   uncapped median would let that one artifact swamp the whole board.
// - Growth factor: 1 + clamp(change_7d, -50, 100)/100 x 0.35. A protocol
//   gaining TVL is worth more at launch; one bleeding TVL is worth less.
//   Unreported growth is neutral.
// - Maturity factor: 0.75 + 0.25 x min(age_days, 1095)/1095, where age is
//   the time the protocol has run with no token recorded (listed_at to the
//   snapshot's as_of). A longer pre-token track record earns up to +33%
//   over a brand-new listing; an unreported listing date counts as 365 days.
// - Breadth factor: 1 + 0.02 x min(extra chains, 5). Distribution across
//   chains is worth a small premium, capped at +10%.
//
// No protocol name is ever special-cased: one function scores every row,
// and every row carries its own multiples so a reader can audit the claim.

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

/** The model's version label: the dashboard names it and the board rows carry it. */
export const MODEL_VERSION = 'calibrated-1';

/** How many early (below-floor) protocols the board adds to the watchlist. */
export const EARLY_ROWS = 200;

/** How many live-token protocols the dashboard's Live view carries, by market cap. */
export const LIVE_ROWS = 24;

const GROWTH_FLOOR = -50;
const GROWTH_CAP = 100;
const GROWTH_WEIGHT = 0.35;
const MATURITY_BASE = 0.75;
const MATURITY_SPAN = 0.25;
const MATURITY_DAYS = 1095;
const UNKNOWN_AGE_DAYS = 365;
const BREADTH_PER_CHAIN = 0.02;
const BREADTH_MAX_EXTRA = 5;
const SHRINK_K = 4;
const SHRINK_MIN_N = 4;
const MULTIPLE_CAP = 3;

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  in_watchlist: boolean;
  implied_value_usd: number;
  model: {
    category_multiple: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    breadth_multiplier: number;
    category_peers: number;
  };
  farm_steps: string[];
}

/** The dashboard's view of one board row: everything the page renders. */
export interface RadarRow extends BoardRow {}

/** A live-token protocol: it already trades, so the page shows the market's value, not a model's. */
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
  model_version: string;
  global_multiple: number;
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

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** Whole days from listed_at to as_of, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The median of a non-empty list of numbers. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * The category multiples, calibrated on the snapshot's traded protocols.
 * Returns the global median and a lookup from category to its multiple and
 * the number of traded peers behind it.
 */
export function calibrate(protocols: SnapshotProtocol[]): { global: number; byCategory: Map<string, { multiple: number; peers: number }> } {
  const ratiosByCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of protocols) {
    if (p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    all.push(ratio);
    if (p.category !== null) {
      const list = ratiosByCategory.get(p.category) ?? [];
      list.push(ratio);
      ratiosByCategory.set(p.category, list);
    }
  }
  const global = Math.min(all.length > 0 ? median(all) : 0.17, MULTIPLE_CAP);
  const byCategory = new Map<string, { multiple: number; peers: number }>();
  for (const [category, ratios] of ratiosByCategory) {
    const n = ratios.length;
    const own = median(ratios);
    const shrunk = n >= SHRINK_MIN_N ? own : (n * own + SHRINK_K * global) / (n + SHRINK_K);
    byCategory.set(category, { multiple: Math.min(shrunk, MULTIPLE_CAP), peers: n });
  }
  return { global, byCategory };
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const PRODUCT_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/**
 * Whether a protocol is a wrapped, staked, bridged or exchange product of a
 * token that already trades — the same line the house's watchlist draws.
 * Such a product is not a launch still to come, so the radar sets it aside.
 */
export function isProduct(p: SnapshotProtocol): boolean {
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return true;
  if (VERSIONED.test(p.name)) return true;
  if (PRODUCT_WORD.test(p.name)) return true;
  return EXCHANGE_PREFIXES.some((x) => p.name === x || p.name.startsWith(`${x} `));
}

/** The multiples one protocol gets, and the implied value they produce. */
export function impliedValue(
  p: SnapshotProtocol,
  asOf: string,
  calib: { global: number; byCategory: Map<string, { multiple: number; peers: number }> },
): { implied: number; categoryMultiple: number; peers: number; growthMult: number; maturityMult: number; breadthMult: number; age: number | null } {
  const cat = p.category !== null ? calib.byCategory.get(p.category) : undefined;
  const categoryMultiple = cat?.multiple ?? calib.global;
  const peers = cat?.peers ?? 0;
  const growthPct = Math.min(GROWTH_CAP, Math.max(GROWTH_FLOOR, finite(p.change_7d, 0)));
  const growthMult = p.change_7d === null ? 1 : 1 + (growthPct / 100) * GROWTH_WEIGHT;
  const age = ageDays(asOf, p.listed_at);
  const ageForModel = age ?? UNKNOWN_AGE_DAYS;
  const maturityMult = MATURITY_BASE + (Math.min(Math.max(ageForModel, 0), MATURITY_DAYS) / MATURITY_DAYS) * MATURITY_SPAN;
  const breadthMult = 1 + BREADTH_PER_CHAIN * Math.min(Math.max(p.chains.length - 1, 0), BREADTH_MAX_EXTRA);
  const implied = Math.max(1, Math.round(p.tvl_usd * categoryMultiple * growthMult * maturityMult * breadthMult));
  return { implied, categoryMultiple, peers, growthMult, maturityMult, breadthMult, age };
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 250_000_000) return 150;
  if (p.tvl_usd >= 50_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

interface CategoryPlay {
  open: (name: string, chain: string, capital: number) => string;
  weekly: string;
  risk: string;
}

/** The category playbooks: the opening position, the weekly action and the risk to watch. */
function playFor(p: SnapshotProtocol): CategoryPlay {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    return {
      open: (n, ch, cap) => `Supply $${cap} of USDC to ${n} on ${ch}, then borrow no more than 40% against it so the position earns on both sides.`,
      weekly: 'add a small deposit or adjust the borrow once',
      risk: 'keep the health factor above 1.5 and check it after any sharp market move',
    };
  }
  if (c.includes('dex')) {
    return {
      open: (n, ch, cap) => `Provide $${cap} of liquidity to ${n}'s busiest stable or major pair on ${ch} and keep the LP position open.`,
      weekly: 'make two or three swaps through the same pool',
      risk: 'prefer a stable or major pair so impermanent loss stays small against the farm',
    };
  }
  if (c.includes('deriv') || c.includes('perpetual')) {
    return {
      open: (n, ch, cap) => `Deposit $${cap} of USDC as margin on ${n} and open one small hedged position rather than a directional bet.`,
      weekly: 'roll or resize the hedge once',
      risk: 'keep margin at least twice the maintenance level so a wick cannot liquidate the farm',
    };
  }
  if (c.includes('curator') || c.includes('allocator')) {
    return {
      open: (n, ch, cap) => `Deposit $${cap} into a ${n} vault on ${ch} and keep the vault shares in the same wallet.`,
      weekly: 'claim or compound any vault rewards once',
      risk: 'read the vault strategy page first and avoid a vault younger than the position you plan to hold',
    };
  }
  if (c.includes('rwa')) {
    return {
      open: (n, ch, cap) => `Mint $${cap} of ${n}'s yield asset on ${ch} through its own app and hold the asset.`,
      weekly: 'check the asset still redeems at par once',
      risk: 'confirm the redemption window and minimum before minting, since RWA exits can be slow',
    };
  }
  if (c.includes('yield')) {
    return {
      open: (n, ch, cap) => `Deposit $${cap} into ${n}'s main vault on ${ch} and keep the shares.`,
      weekly: 'compound the harvested yield once',
      risk: 'check the vault for lockups or withdrawal queues before depositing',
    };
  }
  if (c.includes('chain')) {
    return {
      open: (n, ch, cap) => `Bridge $${cap} of USDC to ${n} and use it in the network's own apps so the wallet builds history on the chain.`,
      weekly: 'make one transaction in a native app',
      risk: 'keep most funds in the wallet rather than one app, since a young chain carries contract risk',
    };
  }
  return {
    open: (n, ch, cap) => `Deposit $${cap} of USDC into ${n} on ${ch} through its own app and keep the position open.`,
    weekly: 'make one qualifying action, such as a deposit, a swap or a vote',
    risk: 'start with the smallest tier and scale only after the first withdrawal works',
  };
}

const joinStep = (text: string, cost: string, time: string): string => {
  let s = `${text} Cost: ${cost}. Time: ${time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  return s;
};

/**
 * A protocol's farm plan: six steps, each an action with what it costs and
 * how long it takes, derived from the protocol's own record — its category,
 * its chains, its TVL and its age. Never a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = chainOf(p);
  const second = p.chains.length > 1 ? p.chains[1]! : null;
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const play = playFor(p);
  const gas = capital >= 150 ? 8 : 4;
  return [
    joinStep(
      `Open a fresh wallet for ${p.name} alone and keep its seed phrase offline; never farm a pre-token protocol from the wallet that holds your savings`,
      'under $3 of gas to fund and make the first transaction',
      '5 minutes',
    ),
    joinStep(play.open(p.name, chain, capital), `$${capital} of capital and about $${gas} of gas`, '15 minutes to set up'),
    joinStep(
      second !== null
        ? `Repeat a half-size position on ${second}, the protocol's second chain, so the farm is visible on more than one network`
        : `Register on ${p.name}'s own points or rewards page if it runs one, using the same wallet, so the position is counted from the start`,
      second !== null ? `about $${Math.round(capital / 2)} of capital and $3 of bridge and gas fees` : 'no fee to register, and never pay a third party to register for you',
      '10 minutes',
    ),
    joinStep(
      `Once a week, ${play.weekly} on ${chain}, so the wallet shows steady use rather than one burst`,
      'about $2 of gas a week',
      '10 minutes a week',
    ),
    joinStep(
      `Hold the position for at least ${hold} days, and while it runs ${play.risk}`,
      `the $${capital} stays in the position for the whole window`,
      `${hold} days`,
    ),
    joinStep(
      `Keep a farm log with the wallet address, the dates and the transaction hashes, and claim any future token only from the link ${p.name} itself publishes`,
      'nothing but the log; a claim never costs a fee',
      '5 minutes',
    ),
  ];
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const calib = calibrate(snapshot.protocols);
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isPreToken(p) && !isProduct(p))
    .map((p) => ({ p, implied: impliedValue(p, snapshot.as_of, calib).implied }))
    .sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const e of early) chosen.set(e.p.slug, e.p);

  const scored = [...chosen.values()].map((p) => ({ p, v: impliedValue(p, snapshot.as_of, calib) }));
  scored.sort((a, b) => b.v.implied - a.v.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  const watchlist = new Set(snapshot.watchlist);
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    listed_at: s.p.listed_at,
    age_days: s.v.age,
    in_watchlist: watchlist.has(s.p.slug),
    implied_value_usd: s.v.implied,
    model: {
      category_multiple: round4(s.v.categoryMultiple),
      growth_multiplier: round4(s.v.growthMult),
      maturity_multiplier: round4(s.v.maturityMult),
      breadth_multiplier: round4(s.v.breadthMult),
      category_peers: s.v.peers,
    },
    farm_steps: farmSteps(s.p, s.v.age),
  }));
}

/** The live-token protocols, by market cap, for the dashboard's Live view. */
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

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot);
  const calib = calibrate(snapshot.protocols);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    global_multiple: round4(calib.global),
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !r.in_watchlist).length,
    live_size: LIVE_ROWS,
    rows: board,
    live: liveRows(snapshot),
  };
  radar.live_size = radar.live.length;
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

/** Why a board is not one the gate will take, or null. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100..4000`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return 'every row shares one implied value: a board that ranks nothing by value is not a ranking';
  }
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
