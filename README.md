# BlindLoad

**Scouting that a VALORANT coach can use before the next match, and a beginner can understand.**

BlindLoad turns professional VALORANT and Game Changers match data into plain answers: where a team hides its traps, who holds the sniper rifle, and what they will buy next round. Every answer appears on a 3D map built from the match data, with the number of rounds behind it.

Built for *Cloud9 x JetBrains: Sky's The Limit Hackathon 2026*, **Category 1: VALORANT Tactical Scouting, Utility Placement & Operator Profiler**.

<!-- Add a screenshot here: docs/brief.png -->

## What it does

| Screen | The question it answers |
|---|---|
| **Brief** | What should we know about this team on this map? The main habits in plain words, compared with other teams, each with an idea for how to respond. |
| **Utility** | Where do they use traps, scouting abilities, smokes and flashes? Repeated spots, a 3D heatmap, and playback of a typical round. |
| **Operator** | Who holds the Operator (or Odin, Marshal, Outlaw), how often, how far forward, and where? |
| **Buy Radar** | What will they buy next? Replays a real match round by round: forecast, reasons, then reveal. |

- **Evidence first.** Every claim shows its rounds, such as "21 of 35". Small samples are marked as hints.
- **Made for beginners too.** Each screen has a short guide, game words explain themselves, and abilities are described in one line.
- **Filters** for team, map, side, agent, player, ability, buy type, time in the round and patch.

## Run it

You need Python 3.12 or newer, Git, and a modern browser. Commands are for macOS and Linux; Windows differences are noted.

**1. Get BlindLoad and its packages**

```bash
git clone https://github.com/Sanskriti8429/BlindLoad.git
cd BlindLoad
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

**2. Get the hackathon data.** It is licensed for the hackathon only, so it is not in this repository. Run this inside the `BlindLoad` folder; `.gitignore` keeps it out of Git.

```bash
git clone --filter=blob:none --sparse https://github.com/cloud9esports/stl-hackathon-2026-grid-starter.git
cd stl-hackathon-2026-grid-starter
git sparse-checkout set val val-ability-supplements meta
cd ..
```

**3. Read some matches.** This takes the 22 matches of one event:

```bash
python core/parse_match.py --find "VCT Americas - Kickoff 2025" --limit 22
```

Any event or team name from `val/series.csv` works. Each match is checked against GRID's official score and prints `OK` when they agree.

**4. Start the app**

```bash
python app/server.py
```

It opens http://127.0.0.1:8000 in your browser.

## Try this first

1. On **Brief**, choose a team and a map, then click the first point to fly to it.
2. Follow its link to **Utility** and press **Play round**.
3. On **Buy Radar**, make your own guess, press **Reveal**, and see who was right.

## How it works

```
GRID match files ──> core/parse_match.py ──> tables on your computer ──> app/ ──> web/
 (events, casts)      rounds, kills,          (never uploaded)       analysis    3D map
                      abilities, loadouts
```

| Folder | What is in it |
|---|---|
| `core/` | Reading the match files, and the buy forecasting model |
| `app/` | The analysis behind each screen, and a small local web server |
| `web/` | The interface and the 3D map (three.js, included in the repository) |
| `tests/` | Tests, using invented data only |

It uses Python with NumPy and zstandard, and plain JavaScript with three.js. There is no build step, account or internet connection needed once the data is downloaded.

The methods, results and limits are explained in [docs/METHODOLOGY.md](docs/METHODOLOGY.md).

## Results

Buy Radar was trained on 16 matches and tested on the 6 matches played after them (VCT Americas Kickoff 2025, 754 team rounds):

| Method | Correct |
|---|---|
| Always guess the most common buy | 62% |
| Look at the last result and last buy | 72% |
| Look at money and kept gear | 77% |
| Buy Radar, without exact money | 73% |
| **Buy Radar, with exact money** | **84%** |

This is one event, so expect different numbers elsewhere. Run `python core/buy_radar.py` to repeat the test on the matches you have loaded.

## Tests

```bash
python -m pytest tests
```

## How we built it

- **PyCharm** is where we run, test, review and commit the project. Its settings are in `.idea/`.
- **Junie** planned the parser update that added agents, patches and loadouts. The plan is in `.junie/`.
- **Claude** wrote much of the code. We chose what to build, ran it on the real matches, checked the results against what we know of the game, and sent back what was wrong.

## Data and credits

- Match data is provided by **GRID** through the hackathon's data repository. It must not be redistributed, used commercially or used for betting. BlindLoad keeps it on your computer.
- Maps are drawn from player positions. No Riot artwork is used.
- Includes [three.js](https://threejs.org) (MIT) and the Saira fonts (SIL Open Font License). See [web/vendor/LICENSES.txt](web/vendor/LICENSES.txt).
- BlindLoad's own code is under the [MIT License](LICENSE).

BlindLoad isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
