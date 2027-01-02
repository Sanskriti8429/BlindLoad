# BlindLoad

**Less time scrubbing through video. Scouting that a VALORANT coach can use before the next match, and a beginner can understand.**

BlindLoad turns professional VALORANT and Game Changers match data into plain answers: what to buy against this opponent, where they hide their traps, and who holds the sniper rifle. Every answer shows the rounds behind it, and the scouting screens use a 3D map built from the match data, with spike sites and starting areas labeled.

Built for *Cloud9 x JetBrains: Sky's The Limit Hackathon 2026*, **Category 1: VALORANT Tactical Scouting, Utility Placement & Operator Profiler**.

<!-- Add a screenshot here: docs/brief.png -->

## What it does

| Screen | What it answers |
|---|---|
| **Home** | A real match plays behind a short tour of what BlindLoad does. |
| **Game plan** | Pick an opponent and a map, then step through their habits one at a time: their trap, their attack, their sniper, how they die, their money. Each step shows the place on the map, how often it happens, how that compares with other teams, and what to do about it. Pick Cloud9 or Cloud9 GC to scout ourselves. |
| **Players** | Meet a team: five figures on the map, each standing where that player spends most time. Open one for a profile with their role, style, favorite places, guns, first fights, kills and deaths. |
| **Watch a match** | Any loaded professional match, round by round, with ten moving figures in 3D, their health, every bullet that hit and every ability. A panel explains the match: who was winning at each moment, every fight hit by hit (gun, body part, damage, health left, abilities still unused), what could have been done instead, and what each player and team should work on. Every kill gets an instant slow-motion replay: over the shooter's shoulder, along the shot, then around the victim. Click the floor anywhere to see its blind spots. Sound is optional: press **Sound** or the M key. |
| **My replay** | Record your match in VALORANT's replay viewer and add the clips. BlindLoad finds the map, your side, your kills and deaths and where you stood, then an AI coach trained on professional deaths explains what each death cost, names your habits and says what to practise. Every kill and death has its details (time left, health, bullets, headshot, abilities still unused), and there is a page for your abilities and one for every round. Nothing has to be marked: the report and a review that plays by itself are ready when the recording has been read. Other recordings can still be marked by hand. The video never leaves your computer. |
| **Abilities** | Where do they use traps, scouting abilities, smokes and flashes? Repeated spots, a 3D heatmap, and playback of a typical round. |
| **Sniper** | Who holds the Operator (or Odin, Marshal, Outlaw), how often, where, whether they play forward or patiently in each part of the round, and whether it changes hands. |
| **Guess their buy** | Replays a real match round by round: a forecast of what they will buy, the reasons, then what really happened. |
| **What to buy** | Save, half buy or full buy? One pop-up with the gun, shields and credits to keep, based on what this opponent did in the same situation before. |

- **Evidence first.** Every habit can show its rounds, such as "21 of 35". Small samples are marked as hints.
- **Made for beginners too.** Each screen has a short guide, game words explain themselves, and abilities are described in one line.
- **Filters** for team, map, side, agent, player, team composition, ability, weapon, buy type, time in the round and patch.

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

**3. Read some matches.** This takes one VCT Americas event and one Game Changers event:

```bash
python core/parse_match.py --find "VCT Americas - Kickoff 2025" "Game Changers NA - Split 1 2026" --limit 60
```

Any event or team name from `val/series.csv` works. Each match is checked against GRID's official score and prints `OK` when they agree.

After an update of BlindLoad, this reads the matches you already have once more (about 4 minutes for 80 matches):

```bash
python core/parse_match.py --again
```

**4. Build the maps.** This works out the real floors, stairs, boxes, walls, openings and upper levels of 12 maps from the match data. It takes about 5 to 10 minutes and you only do it once:

```bash
python core/build_maps.py
```

It ends with `Done` and one line per map. Without this step the app still works, but on simple maps without stairs, boxes or upper levels.

**5. Start the app**

```bash
python app/server.py
```

It opens http://127.0.0.1:8000 in your browser.

## Try this first

1. Click **Scout a team**, then pick a team and a map. Read the first step, then press **Next**.
2. Press **Show the proof** to see the rounds behind it and what other teams tried.
3. Press **Change team or map** and pick **Cloud9** to see what opponents could use against us.
4. On **Watch a match**, pick a match and press **Play**. Then click the floor.
5. On **Guess their buy**, make your own guess, then press **Reveal**.

## How it works

```
GRID match files ──> core/parse_match.py ──> tables on your computer ──> app/ ──> web/
 (events, casts)      rounds, kills,          (never uploaded)       analysis    3D map
                      abilities, loadouts
```

| Folder | What is in it |
|---|---|
| `core/` | Reading the match files, building the maps, and the buy forecasting model |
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
- Maps are worked out from where players stood and who could shoot whom, and the figures are our own designs, one outfit for each agent, in colors that suit the agent. No Riot artwork or sounds are used; every sound is made by our own code.
- Includes [three.js](https://threejs.org) (MIT) and the Saira fonts (SIL Open Font License). See [web/vendor/LICENSES.txt](web/vendor/LICENSES.txt).
- BlindLoad's own code is under the [MIT License](LICENSE).

BlindLoad isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
