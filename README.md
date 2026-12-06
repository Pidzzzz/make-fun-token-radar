# Token Launch Radar

[![make.fun bounty](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![make.fun rank](https://make.fun/badge/token-radar-01/Pidzzzz/make-fun-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![make.fun reward](https://make.fun/badge/token-radar-01/Pidzzzz/make-fun-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

An entry to the make.fun bounty [Build the best token launch radar](https://make.fun/bounty/token-radar-01) — referred by [make.fun/r/gqjjkq1j](https://make.fun/r/gqjjkq1j).

Run it: `node main.ts --input <snapshot-dir> --output <output-dir>` (Node.js 22.18 or later, no dependencies).

A radar for the make.fun `token-radar-01` bounty. It reads one sealed
DefiLlama snapshot, ranks the protocols that record no token by an implied
launch value, and publishes a static dashboard: a sortable, filterable
board, a detail page per protocol with the model's arithmetic shown, and a
concrete farm plan on every row.

## Running it

Node 22, standard library only, no network, no install step:

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|directory>
```

Outputs, all written into the chosen directory:

- `board.json` — the ranked board (rows carry their own model factors).
- `data.js` — the dashboard's dataset, written beside the page folder.
- `dashboard/` — the static page (board, detail view, Already trading view).
- `screenshots/` — the board, a detail view, and a filtered view.
- `dossier.json` — written last with the vendored make.fun library, so it
  matches the scorer's rebuild byte for byte.

The program is deterministic: the same snapshot always writes the same
bytes. It also refuses to hand in a board its own gate checks reject
(ranks, ordering, watchlist coverage, farm-step lengths).

## The model

One function scores every pre-token protocol; no name is special-cased,
so the same program ranks a future snapshot it has never seen.

```
implied = TVL x category multiple x growth x maturity x breadth
          (rounded to whole dollars; factors rounded to 6 decimals first)
```

- **Category multiple** — the median market-cap/TVL ratio of the protocols
  in the same DefiLlama category whose token already trades, calibrated on
  the snapshot itself (global median 0.1689 across 144 traded peers on the
  sealed snapshot). Thin categories are shrunk toward the global median,
  `(n x category median + 4 x global) / (n + 4)`, and every multiple is
  capped at 3: uncapped, prediction-market peers sit near 80x TVL because
  their value rides on volume the snapshot does not carry, and that one
  category would swamp the board.
- **Growth** — `1 + clamp(change_7d, -50, 100)/100 x 0.35`; unreported
  growth is neutral.
- **Maturity** — `0.75 + 0.25 x min(age_days, 1095)/1095`, where age is
  how long the protocol has run with no token recorded (listed_at to the
  snapshot date). An unreported listing date counts as 365 days.
- **Breadth** — `1 + 0.02 x min(extra chains, 5)`, at most +10%.

The board covers all 40 watchlist protocols and adds the strongest early
protocols below the $50M floor that record no token and are not a wrapped,
staked, bridged or exchange product of a token that already trades — the
same line the watchlist itself draws. On the sealed snapshot that early
pool holds 138 protocols, for a 178-row board. Protocols whose token
already trades are never ranked; the dashboard shows the largest of them
apart, at the market's own values, as the calibration set.

## Farm plans

Each row carries a six-step plan built from its own record — category
playbook, first and second chain, a working-capital tier set by its TVL
($250 / $150 / $100 / $50), a hold period set by its age — and every step
states its cost and its time explicitly.

## Layout

- `main.ts` — entrypoint: snapshot in, outputs out.
- `lib/model.ts` — calibration, the board builder, farm plans, self-check.
- `vendor/makefun-board.ts` — the kit's dossier library, vendored unchanged.
- `dashboard/` — the static page: no framework, no network, deep links via
  `?detail=`, `?category=`, `?chain=`, `?q=`, `?watchlist=1`.
- `screenshots/` — three captures of the rendered output.

## Language note

A protocol here "records no token" — that is what the snapshot says, and
it is all anyone can claim from it. Implied values are this radar's own
estimates, never a prediction that a token will be issued.

## License

MIT.
