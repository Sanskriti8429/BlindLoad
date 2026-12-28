# How BlindLoad works

## The problem

Before a match, coaches watch hours of video to answer a few questions: where are the traps, who has the Operator, and when will this team spend? BlindLoad answers them from match data in seconds, and shows the evidence so a coach can decide how much to trust each answer.

## Reading the matches

`core/parse_match.py` streams GRID's event files and writes one row per team per round, kill, ability cast and player loadout.

- **Replayed maps:** when GRID rolls back an abandoned map, everything from it is removed.
- **Two recordings in one file** are kept apart.
- **Checks:** the rounds each team won are compared with GRID's final score for every match. All 22 matches of VCT Americas Kickoff 2025 agree.
- **Weapons:** most kills name the gun. When one doesn't, the last damage dealt to that player is used.

## Repeated spots (Utility, Brief)

A spot is a circle 5 metres in radius. BlindLoad looks for the circle used in the most *different rounds*, so placing three traps in one round counts once. It then removes those casts and looks again, up to three times.

The share is out of rounds where the team *could* have used that ability. For Cypher's trapwire, that means only rounds with Cypher.

The Brief also counts how often other teams use the same kind of ability in the same circle. That separates a team's own habit from a place everybody uses. Spots used in under 20% of rounds are left out.

## Operator profile

- **Held** means a player had the gun when the buy phase ended.
- **Forward** means more than 5 metres from everywhere defenders used abilities during the buy phase. Barriers keep defenders inside that area, so being outside it means they pushed out.
- Positions come from the holder's kills, death and ability casts.

## Buy Radar

A multinomial logistic regression, written in NumPy, predicts a save (under 10,000 of gear for the team), half buy (under 20,000) or full buy. These limits are community conventions.

- **Inputs:** money, gear kept, last result, losses in a row, score, last buy, side, the round's place in the half, and how often the team buys after a loss.
- **No looking ahead:** in the app, each match is forecast by a model trained only on earlier matches. A test in `tests/test_radar.py` changes the match being forecast and checks that the forecast stays the same.
- **Compared with simple rules**, because a model that can't beat one isn't worth using. Without exact money it is only slightly better than a simple rule (73% against 72%). With it, 84% against 77%.
- **Percentages mean what they say:** when it said 95% on average, it was right 95% of the time in the test.

## The 3D map

The floor is every square metre where players were seen. Its height comes from the height recorded with ability casts, using a low value in each square because players also cast while jumping.

## Limits

- GRID records where a player **stood**, not where an ability landed.
- A player who holds an angle quietly, without a kill, death or cast, isn't seen.
- Walls mark the edge of where players were seen. Where one floor is above another, the map shows a single surface.
- In VCT Americas 2025, positions are sampled once per second, so they are less exact.
- Habits describe the past. Teams change, and small samples are only hints. The suggestions in the Brief are general advice, not calculated from results.
