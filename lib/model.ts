// Token Launch Radar — the value model and the farm-plan builder.
//
// Everything in this file is derived from the sealed DefiLlama snapshot at
// run time. No protocol name is hardcoded anywhere: given a future snapshot
// with different protocols, the same code produces that snapshot's board.
//
// Implied value model (per protocol that records no token):
//
//   implied = TVL x category multiple x growth x maturity x breadth
//
// - category multiple: the median market-cap / TVL ratio of the protocols
//   in the same DefiLlama category whose token already trades (mcap_usd
//   recorded). Small categories are shrunk toward the global median so a
//   category with two lucky peers cannot dominate the board:
//   multiple = (n x category median + 4 x global median) / (n + 4).
// - the multiple is CAPPED at 3. Without the cap, Prediction Market peers
//   trade at roughly 80x TVL (a prediction market is not priced off its
//   TVL), and that single category would swallow the whole board. The cap
//   is the model's judgement call, stated here rather than hidden.
// - growth: 1 + clamp(change_7d, -50, +100) / 100 x 0.35. A hot week lifts
//   the estimate by at most 35%, a bad one cuts it by at most 17.5%.
//   A missing change_7d is neutral.
// - maturity: 0.75 + 0.25 x min(age_days, 1095) / 1095. A protocol that
//   has run three years with no token recorded earns the full factor;
//   a brand-new one starts at 0.75. A missing listed_at counts as 365 days.
// - breadth: 1 + 0.02 x min(extra chains, 5), at most +10%: a protocol
//   live on more chains has more surface for a launch.
//
// The result is rounded to whole dollars. Multipliers are rounded to six
// decimals before use, and the rounded factors are written on every board
// row, so a reader can recompute each row's implied value exactly.

export interface Protocol {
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

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number;
  in_watchlist: boolean;
  category_multiple: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  breadth_multiplier: number;
  category_peers: number;
}

export interface TradingRow {
  slug: string;
  name: string;
  symbol: string | null;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  change_7d: number | null;
  mcap_to_tvl: number;
}

/** How many early (below-floor) rows the board adds on top of the watchlist. */
export const EARLY_ROWS = 200;
/** Hard cap on the category multiple; see the header for why. */
export const MULTIPLE_CAP = 3;

const round6 = (x: number): number => Math.round(x * 1e6) / 1e6;
const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length === 0) return 0;
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export interface CategoryStat {
  multiple: number;
  peers: number;
}

export interface ModelStats {
  global_median: number;
  token_peers: number;
  categories: Record<string, CategoryStat>;
}

/**
 * The category multiples, calibrated from the protocols whose token
 * already trades. Peers are every protocol with a recorded market cap
 * (a recorded cap of 0 still counts: it is a real, if tiny, market).
 */
export function calibrate(snapshot: Snapshot): ModelStats {
  const byCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    all.push(ratio);
    const key = p.category ?? 'Uncategorized';
    const list = byCategory.get(key);
    if (list) list.push(ratio);
    else byCategory.set(key, [ratio]);
  }
  const globalMedian = median(all);
  const categories: Record<string, CategoryStat> = {};
  for (const key of [...byCategory.keys()].sort()) {
    const ratios = byCategory.get(key)!;
    const n = ratios.length;
    const shrunk = (n * median(ratios) + 4 * globalMedian) / (n + 4);
    categories[key] = { multiple: round6(Math.min(MULTIPLE_CAP, shrunk)), peers: n };
  }
  return { global_median: round6(globalMedian), token_peers: all.length, categories };
}

/** Whole days from listed_at to the snapshot's as_of date; 365 when unlisted. */
export function ageDays(listedAt: string | null, asOf: string): number {
  if (listedAt === null) return 365;
  const parse = (s: string): number => {
    const [y, m, d] = s.split('-').map((x) => Number(x));
    return Date.UTC(y!, m! - 1, d!);
  };
  const days = Math.floor((parse(asOf) - parse(listedAt)) / 86400000);
  return Math.max(0, days);
}

export function growthMultiplier(change7d: number | null): number {
  if (change7d === null) return 1;
  return round6(1 + (clamp(change7d, -50, 100) / 100) * 0.35);
}

export function maturityMultiplier(age: number): number {
  return round6(0.75 + 0.25 * (Math.min(age, 1095) / 1095));
}

export function breadthMultiplier(chainCount: number): number {
  return round6(1 + 0.02 * Math.min(Math.max(chainCount - 1, 0), 5));
}

/** A protocol records no token when DefiLlama carries neither id nor ticker. */
export function recordsNoToken(p: Protocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

const PRODUCT_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/**
 * A wrapped, staked or bridged product of a token that already trades is
 * not a protocol waiting on its own launch, so it never joins the early
 * rows (the watchlist already excludes them by the same rule).
 */
export function isProduct(p: Protocol): boolean {
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return true;
  if (VERSION_SUFFIX.test(p.name)) return true;
  if (WRAPPED_WORD.test(p.name)) return true;
  return EXCHANGE_PREFIXES.some((x) => p.name.startsWith(x));
}

interface Playbook {
  core: string;
  second: string;
  weekly: string;
  risk: string;
}

const PLAYBOOKS: Record<string, Playbook> = {
  lending: {
    core: 'supply {budget} of a major asset (ETH or a large stablecoin) into the main market, then borrow a small amount against it and repay within the week, so the wallet shows both sides of the market',
    second: 'open a second, smaller supply position in a different market of the same protocol, ideally a stablecoin market',
    weekly: 'check the health factor, rebalance collateral if it drifts, and claim any points or rewards the dashboard shows',
    risk: 'liquidation if collateral falls fast, and smart-contract risk in newer markets; never borrow close to the maximum',
  },
  dexs: {
    core: 'provide {budget} of liquidity to the busiest pair and make several ordinary swaps through the interface, so the wallet has both LP and trader history',
    second: 'add a small position in a second pair, or farm the same pair on the second chain at half size',
    weekly: 'swap a small amount, rebalance the LP range if the price left it, and claim trading rewards or points',
    risk: 'impermanent loss on volatile pairs and MEV on large swaps; keep position sizes small and split swaps',
  },
  derivatives: {
    core: 'deposit {budget} as margin and open small long and short positions over several days, closing each one, so the wallet builds a real trading record rather than one lucky trade',
    second: 'trade the second most liquid market of the same venue at half size, or provide to its insurance or liquidity vault if it has one',
    weekly: 'place a few small trades on different days, keep total open interest modest, and claim any trader points',
    risk: 'liquidation on leverage and funding costs on crowded pairs; use minimal leverage and set stop losses',
  },
  curators: {
    core: 'allocate {budget} into one of the flagship curated vaults, choosing the vault with the longest track record rather than the highest advertised yield',
    second: 'split a smaller amount into a second vault with a different curator or a different underlying asset',
    weekly: 'review the vault allocation and curator notes, move funds only if the strategy changed materially, and claim rewards',
    risk: 'curator and strategy risk on top of the underlying protocol risk; a vault is only as good as its curator',
  },
  rwa: {
    core: 'complete onboarding and KYC if the protocol requires it, then invest {budget} in its main real-world-asset product and hold the position tokens in the farming wallet',
    second: 'join the waitlist or a second product line of the same issuer, such as a different maturity or asset class',
    weekly: 'read the issuer attestation or reserve update, confirm the position still accrues, and claim any distribution',
    risk: 'issuer, custody and redemption risk rather than pure on-chain risk; verify redemption terms before sizing up',
  },
  yield: {
    core: 'deposit {budget} into the main vault or strategy and keep the receipt token in the farming wallet, unstaked elsewhere, so the position is attributable',
    second: 'open a second strategy of the same protocol at half size, preferring a different underlying asset',
    weekly: 'harvest or compound rewards, check the strategy APY against its 30-day average, and claim any points',
    risk: 'strategy and underlying-protocol risk stacked together; yields that look too high usually hide one of the two',
  },
  chain: {
    core: 'bridge {budget} to the chain and use its flagship applications: one swap, one lending position and one NFT or name-service interaction, so the wallet looks like a real early user',
    second: 'deploy or interact with one more native application, and keep a small native-token balance for gas',
    weekly: 'make two or three genuine transactions on different days, try new applications as they launch, and claim ecosystem points',
    risk: 'bridge risk and a crowded farm: chain launches are the most farmed events in crypto, so keep costs low',
  },
  general: {
    core: 'use the protocol\u2019s main product with {budget}: make the core deposit, trade or stake it is built around, through the official interface, and keep the position open',
    second: 'use a second feature of the same protocol at half size, such as another market, pool or product line',
    weekly: 'return for one genuine interaction, claim any points or rewards shown, and note the balance in the farm journal',
    risk: 'smart-contract risk and an uncertain launch date; size every position as if no token ever comes',
  },
};

function playbookFor(category: string | null): Playbook {
  switch (category) {
    case 'Lending':
      return PLAYBOOKS.lending!;
    case 'Dexs':
      return PLAYBOOKS.dexs!;
    case 'Derivatives':
      return PLAYBOOKS.derivatives!;
    case 'Risk Curators':
    case 'Onchain Capital Allocator':
      return PLAYBOOKS.curators!;
    case 'RWA':
      return PLAYBOOKS.rwa!;
    case 'Yield':
    case 'Yield Aggregator':
      return PLAYBOOKS.yield!;
    case 'Chain':
      return PLAYBOOKS.chain!;
    default:
      return PLAYBOOKS.general!;
  }
}

function budgetFor(tvl: number): { full: string; half: string } {
  if (tvl >= 1_000_000_000) return { full: '$250', half: '$125' };
  if (tvl >= 250_000_000) return { full: '$150', half: '$75' };
  if (tvl >= 50_000_000) return { full: '$100', half: '$50' };
  return { full: '$50', half: '$25' };
}

function holdDays(age: number): number {
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/**
 * A six-step farm plan for one protocol. Every step names its cost and its
 * time explicitly, and the amounts scale with the protocol's TVL tier, so
 * the plan is concrete for a small wallet rather than a slogan.
 */
export function farmSteps(p: Protocol, age: number): string[] {
  const book = playbookFor(p.category);
  const budget = budgetFor(p.tvl_usd);
  const chain1 = p.chains[0] ?? 'Ethereum';
  const chain2 = p.chains[1] ?? null;
  const hold = holdDays(age);
  const fill = (s: string): string => s.split('{budget}').join(budget.full);

  const steps: string[] = [];
  steps.push(
    `Set up a fresh wallet for ${p.name} only, back up the seed phrase offline, and fund it on ${chain1} with gas plus a small test amount before committing real size. Cost: about $5 in gas and transfer fees. Time: about 30 minutes, once.`,
  );
  steps.push(
    `Open the core position on ${chain1}: ${fill(book.core)}. Cost: ${budget.full} of working capital plus roughly $2-8 in gas. Time: about 20 minutes to open, then it runs passively.`,
  );
  if (chain2 !== null) {
    steps.push(
      `Extend to the second chain: repeat the core action on ${chain2} at half size (${budget.half}), so the wallet is active on two of ${p.name}'s chains instead of one. Cost: ${budget.half} plus $3-10 of bridge and gas fees. Time: about 25 minutes.`,
    );
  } else {
    steps.push(
      `Register the same wallet on ${p.name}'s official points or rewards page if it has one, and ${book.second}. Cost: $0 beyond gas of about $1-3. Time: about 15 minutes, once.`,
    );
  }
  steps.push(
    `Run the weekly routine: ${book.weekly}. Cost: about $1-5 in gas per week. Time: about 15 minutes a week.`,
  );
  steps.push(
    `Hold the position for at least ${hold} days without churning it; consistency over weeks is what points systems usually reward. Main risk: ${book.risk}. Cost: the opportunity cost of the locked capital, no extra spend. Time: ${hold} days minimum.`,
  );
  steps.push(
    `Keep a farm journal for ${p.name}: log every transaction hash, fee and points balance each week, and if a token ever launches, claim only through links from the protocol's official site or docs and verify the contract address twice. Cost: $0 beyond claim gas later. Time: about 10 minutes a week.`,
  );
  return steps;
}

function scoreRow(p: Protocol, stats: ModelStats, asOf: string, inWatchlist: boolean): BoardRow {
  const age = ageDays(p.listed_at, asOf);
  const stat = stats.categories[p.category ?? 'Uncategorized'];
  const multiple = stat ? stat.multiple : stats.global_median;
  const peers = stat ? stat.peers : 0;
  const growth = growthMultiplier(p.change_7d);
  const maturity = maturityMultiplier(age);
  const breadth = breadthMultiplier(p.chains.length);
  const implied = Math.max(1, Math.round(p.tvl_usd * multiple * growth * maturity * breadth));
  return {
    slug: p.slug,
    name: p.name,
    rank: 0,
    implied_value_usd: implied,
    farm_steps: farmSteps(p, age),
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    listed_at: p.listed_at,
    age_days: age,
    in_watchlist: inWatchlist,
    category_multiple: multiple,
    growth_multiplier: growth,
    maturity_multiplier: maturity,
    breadth_multiplier: breadth,
    category_peers: peers,
  };
}

const byValue = (a: BoardRow, b: BoardRow): number =>
  b.implied_value_usd - a.implied_value_usd || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);

/**
 * The board: every watchlist protocol, plus the strongest early protocols
 * below the floor that record no token and are not a wrapped, staked or
 * bridged product of one that trades. Ranked by implied value, ranks
 * exactly 1..N, implied value never rising as rank ascends.
 */
export function buildBoard(snapshot: Snapshot, stats: ModelStats): BoardRow[] {
  const watch = new Set(snapshot.watchlist);
  const scored = new Map<string, BoardRow>();
  for (const p of snapshot.protocols) {
    if (watch.has(p.slug)) scored.set(p.slug, scoreRow(p, stats, snapshot.as_of, true));
  }
  const early: BoardRow[] = [];
  for (const p of snapshot.protocols) {
    if (watch.has(p.slug)) continue;
    if (!recordsNoToken(p)) continue;
    if (p.tvl_usd >= snapshot.floor_usd) continue;
    if (isProduct(p)) continue;
    early.push(scoreRow(p, stats, snapshot.as_of, false));
  }
  early.sort(byValue);
  for (const row of early.slice(0, EARLY_ROWS)) scored.set(row.slug, row);
  const rows = [...scored.values()].sort(byValue);
  rows.forEach((row, i) => {
    row.rank = i + 1;
  });
  return rows;
}

/** The largest protocols whose token already trades, for calibration. */
export function buildTrading(snapshot: Snapshot): TradingRow[] {
  return snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.tvl_usd > 0)
    .sort((a, b) => b.mcap_usd! - a.mcap_usd! || (a.slug < b.slug ? -1 : 1))
    .slice(0, 24)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      symbol: p.symbol,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      change_7d: p.change_7d,
      mcap_to_tvl: round6(p.mcap_usd! / p.tvl_usd),
    }));
}

/**
 * The program's own copy of the gate's board checks, so a bad board is
 * refused here first with a readable reason. Returns null when the board
 * is clean, else the first problem found.
 */
export function boardIssue(rows: BoardRow[], snapshot: Snapshot): string | null {
  if (rows.length < 100 || rows.length > 4000) return `board holds ${rows.length} rows, outside 100..4000`;
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  const byRank = [...rows].sort((a, b) => a.rank - b.rank);
  for (let i = 0; i < byRank.length; i++) {
    const row = byRank[i]!;
    if (row.rank !== i + 1) return `ranks are not exactly 1..N (rank ${row.rank} at position ${i + 1})`;
    if (!known.has(row.slug)) return `row ${row.slug} is not a protocol in the snapshot`;
    if (seen.has(row.slug)) return `slug ${row.slug} appears twice`;
    seen.add(row.slug);
    if (!Number.isInteger(row.implied_value_usd) || row.implied_value_usd <= 0 || row.implied_value_usd > 100_000_000_000_000) {
      return `row ${row.slug} has an implied value outside the gate's range`;
    }
    if (i > 0 && row.implied_value_usd > byRank[i - 1]!.implied_value_usd) {
      return `implied value rises at rank ${row.rank}`;
    }
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      return `row ${row.slug} has ${row.farm_steps.length} farm steps, outside 3..12`;
    }
    for (const step of row.farm_steps) {
      const len = step.trim().length;
      if (len < 20 || len > 600) return `row ${row.slug} has a farm step of ${len} characters, outside 20..600`;
    }
  }
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `watchlist protocol ${slug} is missing from the board`;
  }
  return null;
}
