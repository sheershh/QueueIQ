# QueueIQ

When a solar farm, wind farm, battery or gas plant asks to connect to the US power grid, it joins an
interconnection queue. Most projects never get built. QueueIQ estimates, for a proposed project on the day it
joins the queue, the chance that it **withdraws** or **reaches commercial operation**, month by month. It treats
the two outcomes as competing risks, so projects still waiting are not thrown away or mislabelled.

It is trained on Lawrence Berkeley National Laboratory's *Queued Up* data: 14,796 projects that entered the PJM,
MISO, CAISO and SPP queues from 2010 to 2025. By the end of 2025, 9,627 of them had withdrawn, 1,230 were
operating and 3,939 were still waiting.

**Live site: https://queueiq-blond.vercel.app.** Pick a county on a 3D map, describe the project, and see
what happened to comparable past projects, plus how the model ranks this one. The same model also answers a
public, cached API at that address. Both run on free hosting.

**The short version of the results:** the model can tell which projects are more likely to get built, but it
does little better than chance at telling which will withdraw. Its probabilities also run too high on recent
projects. The project's value is in the method (leakage-safe features, a pre-registered time-based
evaluation, honest uncertainty), not in a strong predictor. The write-up tells the whole story in plain
language: [reports/writeup.md](reports/writeup.md).

## What I found

All numbers come from code in this repository. They were tested on entry years the model never saw, with
outcomes known at least 3 years out. Ranges in brackets are 95% bootstrap intervals.

- **Reaching operation: the ranking holds up where it can be checked.** On 2014–2017 entrants, the 3-year AUC
  was 0.723 [0.689, 0.760]. Across the seven test years from 2014 to 2020 it ranged from 0.693 to 0.888.
  Size and technology do most of the work: gas projects are built far more often than batteries.
- **It can't be checked on the newest projects.** Only 1 of the 3,299 projects that entered in 2021–22 reached
  operation within 3 years, so ranking for that cohort can't be measured at all.
- **Withdrawal: close to chance.** On the final test (2021–22 entrants), the withdrawal AUC was 0.559
  [0.539, 0.579]. Across the seven earlier test years it ranged from 0.474 to 0.601. Withdrawals seem to be
  driven by things the data doesn't contain, such as financing, contracts and grid-upgrade costs.
- **Probabilities run high.** For 2021–22 entrants the model predicted 51.6% would withdraw within 3 years,
  and 34.3% did. It predicted 4.6% would be operating, and 0.03% were. It over-predicted withdrawal in every
  test year. Missing withdrawal dates in the data explain at most 3% of that gap.
- **The pre-registered model choice did not carry over.** The selection was frozen on 2014–2017 data before the
  final test was run once. On that test, 12 of the 14 other candidates had higher withdrawal skill than the
  selected forest (best: a Cox model with entry year and recalibration, 0.216 vs 0.041). The choice was not
  switched afterwards, because that would mean tuning on the test set.
- **The queue-congestion features did not help withdrawal.** For the random survival forest, the version
  without them scored higher withdrawal skill in development (0.051 vs 0.034) and on the final test (0.167 vs
  0.127). Results for the other model families were mixed.
- **The uncertainty band is honest about its own miss.** The app's band covered the 2021–22 withdrawal
  rate (band 31.1–48.2%, observed 34.3%), but not the operation rate (band 0.7–5.6%, observed 0.03%), and the
  app says so.

Details: [evaluation report](reports/evaluation.md), [model card](docs/model_card.md),
[explanations](reports/explanations.md), [decision log](docs/decisions.md).

## The website and API

**Try it: https://queueiq-blond.vercel.app**

| The story | Over the county queues | Check a project |
|---|---|---|
| ![Home](docs/screenshots/site_home_laptop.png) | ![Columns](docs/screenshots/site_columns_laptop.png) | ![Answer](docs/screenshots/site_answer_laptop.png) |

More: [why the model ranks a project where it does](docs/screenshots/site_why_laptop.png),
["How sure is this?" page](docs/screenshots/site_method_laptop.png),
[phone width](docs/screenshots/site_home_phone.png).

**How to read it.**
1. **The story (home page):** scroll to descend from orbit to the county queues. Every light is a county
   in the 29 covered states that received requests in the five years before 2026; the taller the column,
   the more requests, and the redder, the more of them already withdrew. On the way down: the gigawatts
   that asked to connect and where they stood at the end of 2025, then the 4,380 projects that entered in
   2017–2020 splitting into what had happened to them five years later. With reduced motion each chapter
   is shown as a still (D-065).
2. **Where:** on "Check a project", click a county on the map. Column height shows how many projects asked
   to connect there in the 5 years before 2026; color shows how many of those already withdrew. The darker
   states aren't covered.
3. **What:** pick the technology, size and storage.
4. **What to expect:** a sentence and a grid of 100 squares showing what **actually happened** to
   comparable past projects (same grid operator and technology). The model's percentages ran high on recent
   projects, so the main answer uses real outcomes (decision D-057). The model is used only to rank this
   project against 2021–2025 entrants, and each ranking says how far it can be trusted: moderate evidence
   for reaching operation, weak for withdrawal (D-058).
5. **Details:** the model's month-by-month curves with the **past-error range** (the curves redrawn with
   each of the model's 2014–2020 calibration errors; not a confidence interval, D-046), why the model ranks
   the project where it does, and a shortlist for comparing setups. The "How sure is this?" page lays out
   the evaluation results and limits.

### The API

Every answer the site shows comes from the API. GET requests are cached by Vercel's CDN, so a repeated
question never reaches the model.

```bash
curl -s 'https://queueiq-blond.vercel.app/api/v1/predict?iso=MISO&state=IL&fuel=wind&capacity_mw=200'
```

Routes under `/api/v1`: `predict`, `explain` (grouped Shapley values), `percentiles`, `comparable` (real
outcomes of similar past projects), `options` (valid states, counties and the capacity range), `context`,
`crowding`, `health`, and `POST compare` for up to 5 projects. Invalid input returns 422 with a readable
message.

### Run it locally

Needs the LBNL data file (see [Getting the data](#getting-the-data)), [uv](https://docs.astral.sh/uv/), `make`
and Node.js 22 or later.

```bash
make setup                    # pinned dependencies
make data && make train       # processed data + the deployed model in models/ (about 2 minutes)
make engine site-data         # the model as arrays + the site's data
make engine-api               # terminal 1: the API on http://localhost:8000
make site-dev                 # terminal 2: the site on http://localhost:3000 (/api goes to the API)
```

`make deploy` builds everything the hosted version needs into `build/vercel/` and deploys it with the Vercel
CLI (decision D-064). The model arrays and the site's data are generated, never committed.

The original Streamlit dashboard and the full-model API (Phases 7–9) still run with `docker compose up`, or
`make app` and `make api`.

## Serving it for free

The evaluated model is two random survival forests of 300 trees each. Loaded with scikit-survival, it needs
890 MB of memory and 2.3 seconds to start, which rules out free serverless hosting. `make engine` exports the
same trees to plain arrays, and a numpy-only engine answers from them. It was not retrained or approximated:
tests check that predictions, percentiles and explanations match the original to within 1e-6, so the
evaluation above still describes what is served (D-062).

From [reports/engine_benchmark.md](reports/engine_benchmark.md):

| | Full service (scikit-survival) | Lean engine (numpy) |
|---|---|---|
| Start-up (imports + load) | 2.3 s | 0.2 s |
| Peak memory | 890 MB | 330 MB |
| Prediction, median | 63.7 ms | 1.9 ms |
| Explanation (exact Shapley), median | 752 ms | 129 ms |

The API runs on Vercel's free Hobby plan with no payment method on the account, so it cannot be billed
(D-063). A load test from one laptop ([reports/load_test.md](reports/load_test.md)):

| Scenario | Requests | At once | Throughput | Succeeded | Median latency |
|---|---|---|---|---|---|
| Repeat questions (served by the CDN) | 3,000 | 64 | 186 req/s | 100% | 221 ms |
| New predictions (every request unique) | 600 | 32 | 95.6 req/s | 100% | 272 ms |
| New explanations (every request unique) | 60 | 16 | 3.2 req/s | 100% | 5.1 s |

One client machine and its home connection limit these numbers, so they are a floor, not the ceiling.
Explanations were the weak point: in the first run 6 of 60 timed out. A tree walk that splits only where
the project and a comparison project disagree cut their server time from about 2.0 s to 0.65 s, and the
rerun had none fail.

## How it fits together

```mermaid
flowchart LR
  raw["LBNL Queued Up file<br/>(downloaded by hand,<br/>checksum verified)"] --> data["make data<br/>clean + unify<br/>queue_entries.parquet"]
  data --> feats["make features<br/>leakage-safe features<br/>(only what was known at entry)"]
  feats --> train["make train<br/>4 model families + baselines<br/>deployed forest, history tables,<br/>percentile reference"]
  feats --> evalp["make evaluate<br/>pre-registered backtest<br/>2014-2022 entrants"]
  evalp --> reports["reports/ + model card<br/>past-error band,<br/>evidence labels"]
  census["US Census county shapes<br/>(make geo, checksum verified)"] --> svc
  train --> svc["queueiq.service<br/>features for a new project,<br/>history, percentiles, map,<br/>curves, explanation"]
  reports --> svc
  svc --> engine["make engine<br/>the same forests as<br/>numpy arrays (55 MB)"]
  engine --> api["FastAPI on Vercel<br/>/api/v1, CDN-cached"]
  engine --> sitedata["make site-data<br/>opening cohort, options,<br/>county map data"]
  sitedata --> site["Next.js site<br/>(same Vercel project)"]
  api --> site
```

- **Features** for a new project come from the same code that built the training features. A test re-enters
  1,486 real projects through the service and gets exactly their training features back.
- **Models:** an Aalen-Johansen baseline by region and fuel, cause-specific Cox, cause-specific random survival
  forests and a discrete-time LightGBM model. All were scored on the same time-based splits. The deployed model
  is the forest chosen by the pre-registered rule, refit on all data through 2025.
- **Evaluation** followed a protocol committed before any result was computed (git tag `eval-protocol-v1`).
  Models were developed on 2014–2017 entrants, 2018–2020 were reported only, and 2021–22 was a final test run
  once.

## Limitations

- **Withdrawal is barely predictable from entry-day information.** Use the withdrawal numbers to compare
  setups with each other, not as odds.
- **The probability levels drift.** New requests in these four regions rose from 631 in 2015 to 1,720 in 2021,
  and the rules changed (for example FERC Order 2023). The model, trained mostly on earlier years,
  over-predicts both outcomes for recent entrants.
- **How well the deployed model does is unknown.** It is fit on every project through 2025, so no later cohort
  exists to check it against. That needs 3 to 5 more years of outcomes. The evidence behind it is the backtest
  of the same procedure on earlier years.
- **Horizons are capped.** Results were checked at 3 and 5 years only. The curves out to 8 years are unchecked.
- **Scope:** 4 of the 9 regions in LBNL's data, entry years 2010 on. The other regions lack usable event dates.
- **Missing drivers:** nothing about financing, power purchase agreements, study results or upgrade-cost
  allocations, which is where most withdrawals are decided.
- **Associations only.** Nothing here says what *causes* a project to withdraw or get built.
- **No rate limiting yet.** Repeated questions come from the cache, but anyone can send new inputs, and each
  one runs the model once. The free plan cannot be billed; it can only be throttled.

## Next steps

1. **Re-test when the next LBNL edition arrives.** It will show 2023 entrants at 3 years: the first check of
   the deployed model itself, and of the past-error band.
2. **A second, pre-registered protocol (v2)** that names the better final-test variant (Cox with entry year and
   recalibration) in advance and tests it only on cohorts that don't exist yet. Adopting it after seeing the
   final test would be tuning on the test set.
3. **Features closer to where withdrawals happen,** where they are known at entry: point-of-interconnection and
   substation congestion from the operators' own queue exports, and links to EIA-860 plant data.
4. **Recalibrate by era** instead of one global model, so probability levels follow the current queue.
5. **Other countries (research first).** The US model can't be applied elsewhere: connection rules differ.
   Check whether public queue histories with withdrawal and completion dates exist (for example the UK's
   connections register or India's connectivity grants) before planning a model per country.

## Reproduce the full pipeline

Requires [uv](https://docs.astral.sh/uv/) and `make`. uv installs the pinned Python version (3.12) itself.
On macOS, LightGBM also needs the OpenMP runtime: `brew install libomp`.

```bash
make setup         # install pinned dependencies + git hooks
make data          # verify the raw LBNL file and build the processed dataset
make eda           # exploratory analysis: reports/eda.md + figures
make features      # leakage-safe feature table + reports/features.md
make train         # all models on one time split + reports/model_comparison.md + the deployed model
make evaluate-dev  # development backtest + frozen model selection
make evaluate      # extension + final test (run once) + evaluation report + model card
make explain       # reports/explanations.md (grouped Shapley values, permutation importance)
make error-range   # past-error band for the dashboard (from saved evaluation results)
make check         # lint + tests
make help          # list all targets
```

`make evaluate` re-runs the final test, which the protocol allows only once. Use `make evaluate-render` to
rebuild the report from saved results.

### Getting the data
The LBNL data file needs a free registration, so a script can't download it.
1. Go to https://emp.lbl.gov/queues and download the **Queued Up 2026 Data File (XLSX)**.
2. Save it unchanged as `data/raw/LBNL_Ix_Queue_Data_File_thru2025.xlsx`.
3. Run `make data`. It checks the file's SHA-256 against [docs/data_sources.md](docs/data_sources.md), then
   writes `data/processed/queue_entries.parquet` and [reports/data_quality.md](reports/data_quality.md).

## Data and license

**Data.** *Queued Up Data File. Copyright (c) 2026, The Regents of the University of California, through
Lawrence Berkeley National Laboratory & GridTracker.* Licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Source: https://emp.lbl.gov/queues.
**Changes made:** the data was filtered to PJM, MISO, CAISO and SPP projects entering from 2010, cleaned and
unified (see [docs/decisions.md](docs/decisions.md)), and used to derive features and fit models. The data
file itself is not redistributed. The website serves values derived from it: the model as arrays,
per-county request counts and the outcome counts of past cohorts. The original Streamlit app downloads a
trained model and a trimmed table (13 columns) from this repository's GitHub Releases. Both carry the same
attribution. LBNL and GridTracker do not endorse this project.

**Map shapes.** US Census Bureau cartographic boundary files, 2024 (public domain).

**Code.** MIT License, see [LICENSE](LICENSE). The MIT license covers the code only, not the LBNL data.

## Docs
- [reports/writeup.md](reports/writeup.md): the project in plain language
- [docs/decisions.md](docs/decisions.md): every design decision and why it was made
- [docs/evaluation_protocol.md](docs/evaluation_protocol.md): the pre-registered evaluation protocol
- [reports/evaluation.md](reports/evaluation.md): backtest, final test, bootstrap intervals, calibration
- [docs/model_card.md](docs/model_card.md): intended use, performance, limitations
- [reports/explanations.md](reports/explanations.md): what the model relies on
- [docs/data_sources.md](docs/data_sources.md): provenance, license, checksum
- [docs/data_dictionary.md](docs/data_dictionary.md): column definitions
- [reports/engine_benchmark.md](reports/engine_benchmark.md), [reports/load_test.md](reports/load_test.md):
  serving speed, memory and load
- [reports/data_quality.md](reports/data_quality.md), [reports/eda.md](reports/eda.md),
  [reports/features.md](reports/features.md), [reports/model_comparison.md](reports/model_comparison.md)
