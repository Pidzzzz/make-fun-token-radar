# Token Launch Radar

A ranked radar of protocols whose token does not exist yet, built for the
make.fun `token-radar-01` bounty. It reads one sealed DefiLlama snapshot,
ranks the pre-token protocols by an implied launch value, and hands the
reader a static dashboard: the board, a detail view for every protocol, and
a concrete farm plan for each row.

## Run it

Node 22.18 or later, standard library only, no network:

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|directory>
```

The program writes `board.json`, `data.js`, `dashboard/`, `screenshots/`
and `dossier.json` (written last, with the vendored make.fun library) into
the output directory. It is deterministic: the same snapshot always writes
the same bytes.

## The model

Every protocol that records no token (no market cap, no CoinGecko id, no
symbol) is scored by one function; no name is ever special-cased.

```
implied = TVL x category multiple x growth factor x maturity factor
          x breadth factor          (rounded to whole dollars)
```

- **Category multiple** — the median market-cap/TVL ratio of the protocols
  in the same DefiLlama category whose token already trades, calibrated on
  the snapshot itself. Categories with fewer than four traded members are
  shrunk toward the global median; every multiple is capped at 3, because
  past that TVL is no longer what the market is pricing (a prediction
  market's traded peers sit near 80x TVL on volume the snapshot does not
  carry), and one uncapped category would swamp the board.
- **Growth factor** — `1 + clamp(change_7d, -50, 100)/100 x 0.35`.
  Unreported growth is neutral.
- **Maturity factor** — `0.75 + 0.25 x min(age_days, 1095)/1095`, where age
  is how long the protocol has run with no token recorded. An unreported
  listing date counts as 365 days.
- **Breadth factor** — `1 + 0.02 x min(extra chains, 5)`, capped at +10%.

The board covers every slug on the snapshot's watchlist and adds the 200
strongest early protocols below the floor. Wrapped, staked, bridged and
exchange products of tokens that already trade are set aside, on the same
line the watchlist draws: they are not launches still to come. Protocols
whose token already trades are never ranked; the dashboard shows them
apart, at the market's own values, as the calibration set.

Each row of `board.json` carries its own multiples, so any reader can
audit exactly why a protocol ranks where it does. Each row also carries a
six-step farm plan derived from its own record — category, chains, TVL and
age — with what each step costs and how long it takes.

## Layout

- `main.ts` — the entrypoint: snapshot in, outputs out.
- `lib/model.ts` — the calibrated model, the board builder, the farm plans.
- `vendor/makefun-board.ts` — the kit's library, vendored unchanged; it
  writes `dossier.json`.
- `dashboard/` — the static page (no framework, no network): sortable and
  filterable board, per-protocol detail, the model stated on the page.
- `screenshots/` — the board, a detail view and a filtered view.

## License

MIT.
