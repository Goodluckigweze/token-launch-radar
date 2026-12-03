# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Goodluckigweze/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Goodluckigweze/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Build the best token launch radar. It reads a sealed snapshot of every protocol and writes a web dashboard that ranks the protocols with no token yet by what their launch would be worth, each with the steps to farm it; an AI judge compares the dashboards two at a time, places go by win rate, and the 10 best share $1,325 in rewards.

The radar (model radar-5) scores every pre-token protocol the watchlist's own rule would keep — the 40 on the watchlist plus 158 early ones below the $50M floor — by TVL, seven-day growth, age with no token and chain breadth. The base multiple is calibrated from the snapshot itself: the median market-cap-to-TVL ratio (0.205) across its 129 live-token protocols with a market cap. TVL counts only up to a size cap of $292.5M — the 95th percentile of TVL across the board's own protocols, a modeling choice: the ten largest protocols all count at the same figure, so size alone can never decide a rank — and the board is not a TVL table: the fastest-growing mid-size protocol can outrank a flat giant, leading by 11.6% over the runner-up. The leader is the same protocol for any cap from $12.5M to $557.1M, so the answer does not hinge on the exact percentile. Maturity peaks at two years with no token and fades after five. Each row carries its implied value, its four multipliers and a seven-step farm plan with costs and times. The dashboard is a static page with no network: a sortable, filterable board, a top-5 spotlight, a live model sandbox that re-runs the model in the page, a detail view for every protocol, and the live-token protocols set aside with their market caps.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

Node.js 22.18 or later. The snapshot comes from the competition kit (`input/snapshot.json`); the program writes `out/board.json`, `out/data.js`, `out/dashboard/`, `out/screenshots/` and `out/dossier.json`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=j5snvn0z&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
