// Token Launch Radar — entrypoint (Node 22, standard library only).
//
// Reads the sealed DefiLlama snapshot, ranks the protocols that record no
// token with the calibrated model in lib/model.ts, and writes:
//
//   board.json    the ranked board the gate reads
//   data.js       the dashboard's dataset, written beside the page folder
//   dashboard/    a copy of this repository's static dashboard
//   screenshots/  a copy of this repository's dashboard captures
//   dossier.json  written last, with the vendored make.fun library, so it
//                 matches the scorer's rebuild byte for byte
//
// In the grader the snapshot is at /input and the outputs go to /output.
// Outside it:
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|directory>
//
// (--input also accepts the input directory itself; --output overrides
// MAKEFUN_OUTPUT_DIR.) The program is deterministic: the same snapshot
// always writes the same bytes, which the grader's two runs rely on.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildBoard, buildTrading, calibrate } from './lib/model.ts';
import type { Snapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const root = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;

function fail(message: string): never {
  process.stderr.write(`token-radar: ${message}\n`);
  process.exit(1);
}

/** Reads --name value or --name=value from the arguments, else the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  fail(`no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input`);
}
const outDir = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = JSON.parse(readFileSync(inputFile, 'utf8')) as Snapshot;
const stats = calibrate(snapshot);
const rows = buildBoard(snapshot, stats);
const issue = boardIssue(rows, snapshot);
if (issue !== null) fail(`the model wrote a board the gate would refuse: ${issue}`);
const trading = buildTrading(snapshot);

mkdirSync(outDir, { recursive: true });

const boardDoc = {
  as_of: snapshot.as_of,
  floor_usd: snapshot.floor_usd,
  model: {
    global_median_multiple: stats.global_median,
    token_peers: stats.token_peers,
    multiple_cap: 3,
    formula: 'implied = tvl_usd x category_multiple x growth_multiplier x maturity_multiplier x breadth_multiplier',
  },
  rows,
};
writeFileSync(join(outDir, 'board.json'), `${JSON.stringify(boardDoc, null, 2)}\n`);

const data = {
  as_of: snapshot.as_of,
  floor_usd: snapshot.floor_usd,
  protocols_scanned: snapshot.protocols.length,
  watchlist_size: snapshot.watchlist.length,
  global_median_multiple: stats.global_median,
  token_peers: stats.token_peers,
  rows,
  trading,
};
writeFileSync(join(outDir, 'data.js'), `window.RADAR_DATA = ${JSON.stringify(data)};\n`);

/** Copies a directory's regular files (no dotfiles) into the output, sorted by name. */
function copyFlat(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const names: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    names.push(name);
  }
  return names;
}

const pageFiles = copyFlat(join(root, 'dashboard'), join(outDir, 'dashboard'));
if (!pageFiles.includes('index.html')) fail('dashboard/ holds no index.html in this repository');

const shots = copyFlat(join(root, 'screenshots'), join(outDir, 'screenshots'));
if (shots.length < 3 || shots.length > 4) {
  fail(`screenshots/ holds ${shots.length} images: hand in 3 (the board, a detail view, a filtered view)`);
}

// Written last, from the finished output, exactly as the scorer rebuilds it.
writeFileSync(join(outDir, 'dossier.json'), buildDossier(outDir, { text_max_bytes: TEXT_MAX_BYTES }));

const early = rows.filter((r) => !r.in_watchlist).length;
process.stdout.write(
  `token-radar: ${snapshot.protocols.length} protocols scanned, ${snapshot.watchlist.length} watchlist rows, ` +
    `${early} early rows, ${rows.length} total; global median multiple ${stats.global_median} from ${stats.token_peers} traded peers\n` +
    `token-radar: wrote board.json, data.js, dashboard/ (${pageFiles.length} files), screenshots/ (${shots.length} images) and dossier.json in ${outDir}\n`,
);
