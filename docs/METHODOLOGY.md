# How BlindLoad works

## The problem

Before a match, coaches watch hours of video to answer a few questions: where are the traps, who has the Operator, and when will this team spend? BlindLoad answers them from match data in seconds, and shows the evidence so a coach can decide how much to trust each answer.

## Reading the matches

`core/parse_match.py` streams GRID's event files and writes one row per team per round, kill, ability cast and player loadout.

- **Replayed maps:** when GRID rolls back an abandoned map, everything from it is removed.
- **Two recordings in one file** are kept apart.
- **Checks:** the rounds each team won are compared with GRID's final score for every match. All 22 matches of VCT Americas Kickoff 2025 agree.
- **Weapons:** most kills name the gun. When one doesn't, the last damage dealt to that player is used.

## Repeated spots (Abilities, Game plan)

A spot is a circle 5 metres in radius. BlindLoad looks for the circle used in the most *different rounds*, so placing three traps in one round counts once. It then removes those casts and looks again, up to three times.

The share is out of rounds where the team *could* have used that ability. For Cypher's trapwire, that means only rounds with Cypher.

The Game plan also counts how often other teams use the same kind of ability in the same circle. That separates a team's own habit from a place everybody uses. Spots used in under 20% of rounds are left out.

## What to do about a trap (Game plan)

For the spot an opponent traps most, BlindLoad takes every round in which it was trapped and looks at the attackers.

- GRID doesn't record where abilities land, so an ability counts as used on the spot when the player stood within 40 metres and aimed within 15 degrees of it. This is an estimate.
- For each type of ability (scouting, flashes, damage, smokes) it compares the attackers' win rate with and without it. Both sides need at least 5 rounds.
- One is suggested only if it won at least 5 percentage points more. Small samples are pulled towards the average when ranking, and anything under 15 rounds is marked as a small sample.
- It then looks for a place Cloud9 has already used that kind of ability towards the spot.

These comparisons show what went together. They don't prove what caused a win.

**Scouting ourselves:** picking Cloud9 or Cloud9 GC runs the same analysis on our own teams. "Other teams" always means teams in the same league: VCT or Game Changers.

Attackers' casts from before the round and its first 5 seconds are not used for repeated spots, because every attacker stands at the start then.

## Sniper

- **Held** means a player had the gun when the buy phase ended.
- **Forward** means more than 5 metres from everywhere defenders used abilities during the buy phase. Barriers keep defenders inside that area, so being outside it means they pushed out.
- Positions come from the holder's kills, death and ability casts.

## What to buy

1. **Find the same situation.** Earlier rounds where the opponent had the same last result and the same last buy. The rounds after a pistol, and overtime, are matched separately.
2. **Work out what they'll do.** The opponent's own choices in those rounds count most. When there are few of them, all teams' choices in the same situation carry more weight.
3. **Choose a buy the player can afford.**
   - Rifle and shields affordable: full buy.
   - Last round before credits reset: spend everything.
   - Otherwise a half buy, if half buys have won at least 40% of rounds against what the opponent is likely to have, or if saving wouldn't pay for a rifle next round.
   - Otherwise save, keeping enough for a rifle and heavy shields next round where possible.
4. **Name the gun.** The one professionals carried most in that kind of buy, within the player's credits.

The 40% line is our own choice. Prices were checked for patch 13.11. The advice comes from professional teams, which play together more closely than most ranked teams. It is for preparation and practice: the player types everything in, and BlindLoad never reads or touches the game.

## Players

- A player's place is the 5-metre circle they were seen in most, from kills, deaths and ability casts.
- **Style** comes from two numbers. Holding the Operator in 25% of rounds or more is "Sniper". Otherwise it is how often they are in the first kill of a round, as killer or victim. Two of ten players are in it, so 20% is normal: 27% or more is "First into fights", 13% or less is "Waits for the right moment".

## Watch a match

- **What is real:** the time of every kill, ability and plant, where the players stood at those moments, and a few recorded positions of everyone in each round.
- **What is estimated:** the walk in between. The player waits, then takes the shortest way over the map's floor at about 5.4 metres per second, and arrives on time. If there was less time than that, they move faster.
- A figure turns toward the victim when it shoots and along the aim direction when it uses an ability. At other times it faces the way it walks.
- The instant replay starts 1.5 seconds before the kill and slows to a fifth of normal speed as the shot lands. Running, aiming and falling are animated by us. The data only says where, when and with which gun.

## Blind spots

- From the clicked place, straight lines are drawn to every square metre of floor within 38 metres. If a line leaves the floor, a wall is in the way and that square is hidden.
- A hiding place is hidden floor right beside floor you can see, 2 to 26 metres away. At most eight are shown, at least 6 metres apart.
- Walls are the straightened edge of where players were seen, the same ones drawn on the map. Boxes, doors, windows and height aren't included, so this is a guide and not an exact line of sight.
- **Check:** the app tests the same lines on real gun kills from the loaded matches (up to about 900 on each map) and shows how many were clear. Kills through walls and smokes count against it.

## My replay

- The recording is opened by the browser on the player's own computer. Only the marked moments go to the local app. Nothing is sent to the internet.
- The player marks each kill and death and clicks where they were. BlindLoad does not read the video by itself.
- Deaths within 8 metres of each other on the same side count as one habit.
- "Pros won" counts professional kills and deaths within 6 metres of the same place, on the same map and side. At least 8 are needed.
- It is for learning after a match. It does not run during a game.

## Buy Radar

A multinomial logistic regression, written in NumPy, predicts a save (under 10,000 of gear for the team), half buy (under 20,000) or full buy. These limits are community conventions.

- **Inputs:** money, gear kept, last result, losses in a row, score, last buy, side, the round's place in the half, and how often the team buys after a loss.
- **No looking ahead:** in the app, each match is forecast by a model trained only on earlier matches. A test in `tests/test_radar.py` changes the match being forecast and checks that the forecast stays the same.
- **Compared with simple rules**, because a model that can't beat one isn't worth using. Without exact money it is only slightly better than a simple rule (73% against 72%). With it, 84% against 77%.
- **Percentages mean what they say:** when it said 95% on average, it was right 95% of the time in the test.

## The 3D map

Spike sites are where the spike was planted most. Starting areas are where each side stood when the buy phase began.

The floor is every square metre where players were seen. Its height comes from the height recorded with ability casts, using a low value in each square because players also cast while jumping.

**What is real and what is decoration.** The floor, its height and its edge come from player and ability positions. The edge is straightened into walls, which moves it by less than about a metre in most places. Buildings, roofs, plants, rock and sky are decoration. They fill places where nobody was seen, so a roof means "no data here", not "there is a building here". Each map has its own time of day and stone color, which are our own choice.

**Figures.** One original outfit for each role (Duelist, Initiator, Controller, Sentinel), with a suit color for each player. They are not the game's agents. From far away they are drawn at three times life size so they can be seen.

**Picture.** Light is calculated in high dynamic range and fitted to a normal screen. Surfaces, clouds and figures are computed by the app, and no picture files are used. On "Graphics: auto", the app lowers sharpness and soft shade when a computer can't keep up.

## Limits

- GRID records where a player **stood**, not where an ability landed.
- A player who holds an angle quietly, without a kill, death or cast, isn't seen.
- Walls mark the edge of where players were seen. Where one floor is above another, the map shows a single surface.
- In VCT Americas 2025, positions are sampled once per second, so they are less exact.
- Habits describe the past. Teams change, and small samples are only hints. Only the advice about traps is calculated from results. The other suggestions are general advice.
