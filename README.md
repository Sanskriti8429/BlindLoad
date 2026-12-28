# BlindLoad

*See what your team can't. Read what they carry.*

BlindLoad is a scouting and decision-support tool for professional VALORANT and Game Changers coaches. Before each round it helps answer three questions:

1. What will the opponent probably buy?
2. Where will they probably hit?
3. How exposed is my setup, and what should I buy in response?

Built for the JetBrains hackathon, **Category 1: VALORANT Tactical Scouting, Utility Placement & Operator Profiler**.

> **Status:** work in progress. See the [Roadmap](#roadmap) for what is built and what is planned.

---

## Table of contents

- [The problem](#the-problem)
- [Features](#features)
- [How it works](#how-it-works)
- [Project structure](#project-structure)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
- [Data and licensing](#data-and-licensing)
- [Methodology and evaluation](#methodology-and-evaluation)
- [Limitations](#limitations)
- [Roadmap](#roadmap)
- [How we used JetBrains tools](#how-we-used-jetbrains-tools)
- [Testing](#testing)
- [Team](#team)
- [Disclaimer](#disclaimer)

---

## The problem

Coaches prepare for opponents by watching hours of VODs and tracking economy and positioning by hand. Three things are hard to do manually:

- **Economy reads.** Whether a team will save, force or full-buy depends on credits, score, loss streaks and the team's own habits.
- **Positioning.** It is easy to miss that two players are watching the same angle while a lane stays uncovered.
- **Connecting the two.** Knowing the likely buy and the likely entry point, and what loadout counters them, usually lives in a coach's head.

BlindLoad turns official match data into short, readable answers for these questions.

---

## Features

| Feature | What it does | Status |
|---|---|---|
| **Buy Radar** | Predicts the opponent's next-round buy (save, half-buy, full-buy) with probabilities and plain-language reasons. | Planned |
| **Team economy fingerprints** | Labels each team's buying style (for example disciplined saver or aggressive forcer) and uses similar teams as a fallback when data is thin. | Planned |
| **Weapon Atlas** | Shows which weapons are used from which map zones, by side and buy type. Includes zone cards and a weapon threat map. | Planned |
| **Blind Spot Analyzer** | Shows which areas of a map a team cannot see or is exposed to, using line-of-sight calculations. | Planned |
| **Coverage check** | Combines blind spots with common enemy weapons, for example "B main is uncovered and Operators are common on the far lane." | Planned |
| **Decision layer** | Combines the above into a suggested loadout. | Stretch goal |
| **Training drills** | Quizzes such as guess the weapon, find the blind spot, and replay a real round. | Stretch goal |
| **Scouting brief** | One-page report on the next opponent. | Stretch goal |

### Example output (illustrative)

> *"Likely force buy (64%). After a loss with about 3,800 credits per player, this team forces most of the time. Expect SMGs and Sheriffs at close entries and few Operators. B main is uncovered in your default setup."*

---

## How it works

```
Official match data (outside the repo)
        |
        v
   Parser / state tracker
        |
        v
   Parquet + DuckDB tables
   (rounds, duels, position samples)
        |
        +--> Buy Radar ------------+
        +--> Weapon Atlas ---------+--> Decision layer --> API --> Web dashboard
        +--> Map grid + visibility-+
```

1. **Parse.** Stream the raw match files and rebuild the state of each round (credits, weapons, positions, kills).
2. **Aggregate.** Store round, duel and position tables in local analytical storage.
3. **Model.** Train a buy predictor, build the weapon-by-zone table, and compute line of sight on a map grid learned from where players actually move.
4. **Serve.** Expose results through a small API.
5. **Show.** An interactive map and dashboard for the coach.

---

## Project structure

```
blindload/
  README.md
  .gitignore
  requirements.txt
  core/        parsing, features, models, geometry and visibility
  data/        local data folder (git-ignored except .gitkeep)
  api/         FastAPI service
  web/         front-end dashboard (TypeScript)
  tests/       unit and integration tests
```

---

## Tech stack

| Layer | Tools |
|---|---|
| Languages | Python 3.12, TypeScript |
| Data handling | Polars, DuckDB, Parquet |
| Models | LightGBM (buy and weapon prediction) |
| Geometry | NumPy, Shapely |
| API | FastAPI, Pydantic, Uvicorn |
| Front end | React, Vite, Tailwind, canvas-based map |
| Testing | pytest, Vitest |

*Update this table to match what the team actually uses. Additions under consideration (PyTorch duel model, SHAP explanations, caching) are listed in the roadmap.*

---

## Getting started

### Prerequisites

- Python 3.12 or newer (`python --version`)
- Node.js 20 or newer (for the web app)
- Git
- Your own licensed copy of the match data (see [Data and licensing](#data-and-licensing))

### 1. Clone the repository

```bash
git clone <your-repo-url>
cd blindload
```

### 2. Create and activate a virtual environment

```bash
python -m venv .venv
```

| System | Activate command |
|---|---|
| Windows PowerShell | `.venv\Scripts\Activate.ps1` |
| Windows cmd | `.venv\Scripts\activate.bat` |
| macOS / Linux | `source .venv/bin/activate` |

You should see `(.venv)` at the start of your terminal line.

If PowerShell blocks the script, run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once and try again.

### 3. Install dependencies

```bash
pip install --upgrade pip
pip install -r requirements.txt
```

### 4. Get the hackathon data (kept outside this repo)

Clone the official data repository **next to** this project, never inside it:

```
hackathon/
  stl-hackathon-2026-grid-starter/   <- data repo (never commit it)
  blindload/                         <- this project
```

```bash
git clone --filter=blob:none --sparse https://github.com/cloud9esports/stl-hackathon-2026-grid-starter.git
cd stl-hackathon-2026-grid-starter
git sparse-checkout set val val-ability-supplements meta
cd ../blindload
```

Point the code at it (default is `../stl-hackathon-2026-grid-starter`):

```bash
export STL_DATA_DIR=../stl-hackathon-2026-grid-starter      # macOS / Linux
$env:STL_DATA_DIR = "..\stl-hackathon-2026-grid-starter"    # Windows PowerShell
```

Feeds are Zstandard-compressed JSON Lines (`.jsonl.zst`) and are read as a stream. Do not decompress them to disk.

### 5. Check the data fields

Confirm the fields the project depends on (weapon per kill, positions, money) exist in a real match:

```bash
python core/probe.py --series 2748743
```

The probe prints field paths and types only, not values.

### 6. Run the API

```bash
uvicorn api.main:app --reload
```

The interactive API docs will be at `http://127.0.0.1:8000/docs`.

### 7. Run the web app

```bash
cd web
npm install
npm run dev
```

*Commands in steps 5 to 7 will work once those modules are added.*

---

## Data and licensing

This project uses official VALORANT match data recorded by GRID, provided through the Sky's The Limit 2026 hackathon data repository.

- The data is licensed for building this hackathon project, during the hackathon. No redistribution, no commercial use (including betting), and no use in other projects afterwards.
- The data is **not** part of this repository. Judges and users get it from the official data repository (see [Getting started](#getting-started)).
- Raw feeds, decompressed copies and extracts built from them (Parquet, DuckDB, CSV, caches, copies of `meta/`) are excluded by `.gitignore` and are never committed.
- Code, charts, screenshots and aggregate results may be committed. Trained models are kept out of git to stay on the safe side.
- No Riot artwork is used. Map views are drawn from data-derived grids.

---

## Methodology and evaluation

**Buy Radar**
- Features are known before the buy phase: team credits, round number, side, score, loss streak and carried-over weapons, plus each team's own habits.
- Validated on held-out matches, split by time, not randomly.
- Compared against simple baselines such as "always predict the most common buy for this situation."
- Metrics: accuracy and log loss, plus calibration checks so that "64%" really means roughly 64%.

**Weapon Atlas**
- A table of weapon usage by map, side, zone and buy type, built from kill events.
- Small-sample cells are shrunk toward overall averages. The sample size is shown on every card, and cells below a minimum are hidden.

**Blind Spot Analyzer**
- The data has no wall geometry, so the map is approximated from where players walk, then line of sight is computed with ray casting.
- Validated using real kills and damage events: if the model says two positions cannot see each other but one killed the other, that is an error. This test decides whether the module ships.

---

## Limitations

- Results show **tendencies and associations**, not proven causes.
- Patterns reflect what professional and Game Changers teams did, not necessarily what is optimal. They may not transfer to ranked play.
- The learned map is an approximation. It ignores height, doors and one-way setups.
- Some data fields were unverified when this was written.
- Teams with few rounds in the data produce less reliable predictions.
- Equipped weapon at the moment of an event can be missing or stale.

---

## Roadmap

- [ ] Verify data fields with the probe script
- [ ] Parser and state tracker
- [ ] Round, duel and position tables
- [ ] Buy Radar baseline and model
- [ ] Weapon Atlas table and zone cards
- [ ] Map grid and visibility for one map
- [ ] Coverage check (blind spots plus common weapons)
- [ ] Web dashboard with interactive map
- [ ] Decision layer
- [ ] Training drills
- [ ] Scouting brief export
- [ ] Demo video and submission

Scope rule: ship Buy Radar, the Weapon Atlas and one map's blind spots first. Everything else is a stretch goal.

---

## How we used JetBrains tools

*Fill this in honestly with what the team actually used. Example:*

- **PyCharm** for the Python analysis code, debugging and tests
- **WebStorm** for the TypeScript front end
- **DataGrip** for browsing the DuckDB tables
- **Junie** for generating tests and boilerplate

---

## Testing

```bash
pytest
```

Priority areas for tests: the parser and state tracker, the buy-prediction features (no leakage from future rounds), and the visibility geometry using positions with known answers.

---

## Team

| Name | Role |
|---|---|
| | Data and models |
| | Front end |
| | Domain expert and product (VALORANT game knowledge, scope, README, demo) |

---

## Disclaimer

BlindLoad isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing VALORANT. VALORANT and Riot Games are trademarks or registered trademarks of Riot Games, Inc.

BlindLoad is a coaching-preparation tool. It is not intended for betting or wagering of any kind.
