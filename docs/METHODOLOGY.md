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
- **What is estimated:** the walk in between. The player waits, then takes the shortest way over the map's real floors and stairs at about 5.4 metres per second, and arrives on time. If there was less time than that, they move faster. If nobody could run that fast (over 11 metres per second), they are moved at once, because it was a teleport or a late position.
- A figure turns toward the victim when it shoots and along the aim direction when it uses an ability. At other times it faces the way it walks.
- The instant replay starts 1.5 seconds before the kill and slows to a fifth of normal speed as the shot lands. Running, aiming and falling are animated by us. The data only says where, when and with which gun.

## Blind spots

- From the clicked place, straight lines are drawn to every square metre of floor within 38 metres. If a line leaves the floor, a wall is in the way and that square is hidden.
- A hiding place is hidden floor right beside floor you can see, 2 to 26 metres away. At most eight are shown, at least 6 metres apart.
- Lines go from eye height to head height, so boxes, low walls, openings and upper floors count. The map is measured from play (see "The 3D map"), so this is a guide and not an exact line of sight.
- **Check:** the app tests the same lines on real gun kills from the loaded matches (up to about 900 on each map) and shows how many were clear. Kills through walls and smokes count against it.

### The analysis beside a match

- **Hits.** GRID records every hit: who, on whom, with what, the body part, the damage and the health left. `hits.csv` keeps them. Burning and poison arrive as many small hits and are shown as one. We checked 140 player totals from 14 maps against the totals GRID keeps itself: kills and damage were the same in all of them. Deaths were the same in 135; the others died without an enemy, for example to the spike, and such deaths are not fights.
- **Not accuracy.** Shots that miss are not in the data. So we show where bullets landed (26% of those that hit landed on the head), never a hit rate.
- **A fight** is every hit between the two players, and on the victim, in the 6 seconds before the kill, back to the last pause of 3 seconds.
- **Win chance** comes from the coach's round model: who is alive, the side and the spike. It doesn't know guns, money, health or the time left. The turning point is the kill or plant that moved it most towards the winner.
- **What could have been done** is chosen from facts, at most three per fight: a second fight from the same spot, several enemies at once, low health, an ability used just before, a weak gun for the range, no teammate near, abilities left unused, hits that never reached the head. Sentences with a percentage are counted in the loaded matches. The advice itself is general and we can't prove that it would have changed this fight.
- **Gun against gun** counts how often one gun beat the other at four ranges (up to 10, 20, 30 metres and beyond). It is only shown from 50 fights. The loser's gun is the last one they hit somebody with, or else their most expensive one, so it is sometimes wrong.
- **Closest cover** is the nearest floor within 8 metres, in a straight walk, that the shooter could not see on our map. Our maps lack small objects, and other enemies may see that place.
- **Abilities left** are followed from the charges in the feed. Compared with the next complete snapshot, 93 to 97% were the same; most differences were abilities that had refilled. The feed never says where an ability landed, so the app shows who used it and where they stood.
- **Team habits** use the same test as the coach, on all deaths of a team in the match.

## My replay

- The recording is opened by the browser on the player's own computer. Only the marked moments go to the local app. Nothing is sent to the internet.
- **Reading a recording.** BlindLoad reads recordings of VALORANT's replay viewer, in the browser. Every 1.5 seconds it looks at seven small parts of the picture:
  - the card with the watched player's name, which is compared as a shape with the names in the kill feed to find that player's kills and deaths;
  - the minimap, whose outline is laid over the floors we worked out from match data, in all four directions. The best overlap tells which map it is and turns a spot on the minimap into a place on our map;
  - the watched player's yellow ring on the minimap, just before each kill or death;
  - the spike's sign under the team that carries it, which shows who attacks;
  - the clock and score at the top, which cut the recording into rounds and tell who won them;
  - the watched player's health, bullets and ability charges at the bottom.
- **Kill and ability details.** Around each kill or death the app looks again, closer together, and compares: health left after a kill, time from the first hit to the death, bullets fired, which abilities were still ready and how long ago the last one was used. A headshot is the sign in the kill feed. An ability counts as used when its charges go down after the round has started, so traps placed in the buy phase are not counted. Digits are compared with digits we draw ourselves in an open font.
- **Tested on** four recordings of one Ascent match (about 3 minutes, 1080p). All 11 kills in the feed were found, and both deaths of the watched player. One of them happened before its clip began, so its place was left open. To test kills, we put another player's name on the card: the 2 kills and 1 death of that player were found. At low-quality 720p the death was found, but not its place. For the new details we checked the same recordings by eye: in 13 test pictures nearly all numbers were read correctly, and every headshot was right. Health, bullets and abilities can only be read for the player the camera follows. Other maps and later rounds are not tested yet.
- **Choosing yourself.** The app starts with the player the camera followed most. Anybody who died in the recording can be chosen instead. For somebody who wasn't followed, kills and deaths come from the kill feed, and places of deaths from the blue X the viewer draws on the minimap. In our clips all 4 such deaths that we could check by eye were right. The places of their kills, and of deaths on the red team, stay open: those fights are still coached, but not shown on the map.
- **No marking needed.** The report opens by itself, and the review plays the most costly deaths and the best kill with the coach's comments. The chosen name's shape is remembered in the browser. A fight without a known place still counts for the coach.
- **Walking into a fight.** For the followed player the app also measures how far they moved in the 5 seconds before a death. This is told for single deaths only: we have no professional numbers to compare it with.
- No pictures from the game are stored in BlindLoad. A recording that can't be read, for example one made while playing, can be marked by hand instead.
- Deaths within 8 metres of each other on the same side count as one habit.
- A place where the player died twice or more is shown as a repeat. We no longer call single places "risky": even the places with the worst pro record (under 45% won) were won 47.5% of the time in other matches, so the place alone says little.
- It is for learning after a match. It does not run during a game.

## The coach

The coach explains deaths with two models trained on the user's computer from the loaded matches. With our 80 matches that is 25,764 gun deaths in 3,836 rounds. Both are logistic regressions written in NumPy. We also tried a small neural network: it was not better (AUC 0.753 against 0.751 for trades, 0.830 against 0.831 for rounds), so we kept the model that can be explained.

- **Round chance:** how likely a team is to win, from who is alive, the side and the spike. On matches it had not seen, an early version that also used the time reached AUC 0.83.
- **Trade chance:** how likely a teammate kills the killer within 5 seconds, from the distance to the two nearest teammates, who is alive, enemies within 20 m, the side and the spike. On unseen matches: AUC 0.74. In five equal groups it predicted 5, 17, 28, 38 and 52%, and 5, 16, 29, 39 and 51% happened.
- **What we learned from pros:** a teammate nearby does not make the duel itself easier (pros won 47 to 49% of fights with one within 15 m). It makes an answer likely: 44% within 5 m, 4% beyond 30 m. Teams won 57% of rounds after an answered death and 23% after an unanswered one. Fighting again within 3 seconds of a kill from the same spot was won 35% of the time.
- **Abilities and kills:** pros died without having used any ability in the round in 12% of deaths (Duelists 16%, Sentinels 23%). They won 40% of fights within 2 seconds of using one and 47% within 5 seconds, which fits the advice to use it first and fight after. We did not find that using more abilities makes a single duel easier. 14% of pro kills opened the round, and those teams won 70% of the rounds. 22% answered for a teammate (59% won), and 22% came within 5 seconds of an own ability.
- **Habits:** eight things are counted in the player's deaths and in pro deaths: no ability used, caught within 2 seconds of using one, alone (over 20 m from the nearest teammate), not answered, staying after a kill, dying alone while ahead, dying first, and being surrounded. A habit needs at least 5 deaths where it can be told and a result that a pro would reach by chance less than 1 time in 10. Below 3 in 100 it is called clear. Run on 1,631 pro matches with 10 or more deaths, it names a habit in 38% and a clear one in 16%, so a single match can still mislead. Agents use abilities at very different rates and the app doesn't know the player's agent, so for the two ability habits it compares with the role that does it most, not with the average.
- **Scouting opponents:** we split every team's matches in two halves and compared them. Only dying alone came back (correlation 0.45 between halves); the others were between 0.02 and 0.22. So "How they die" in the game plan uses only that one, over all maps, and only when it differs clearly from the league.
- **Limits:** other players' positions at a death are estimates between known points (half of them within 3 seconds). The numbers show what goes together, not proof of what causes what. Pros play as fixed teams, so ranked players will usually look a bit worse. The coach can't see aim, crosshair placement or voice chat.

## Buy Radar

A multinomial logistic regression, written in NumPy, predicts a save (under 10,000 of gear for the team), half buy (under 20,000) or full buy. These limits are community conventions.

- **Inputs:** money, gear kept, last result, losses in a row, score, last buy, side, the round's place in the half, and how often the team buys after a loss.
- **No looking ahead:** in the app, each match is forecast by a model trained only on earlier matches. A test in `tests/test_radar.py` changes the match being forecast and checks that the forecast stays the same.
- **Compared with simple rules**, because a model that can't beat one isn't worth using. Without exact money it is only slightly better than a simple rule (73% against 72%). With it, 84% against 77%.
- **Percentages mean what they say:** when it said 95% on average, it was right 95% of the time in the test.

## The 3D map

Spike sites are where the spike was planted most. Their letters (A, B, C) are not in the data: we took the order from written map guides, and a map with a missing site keeps the plain name "Spike site". Starting areas are where each side stood when the buy phase began.

`core/build_maps.py` works out the shape of 12 maps in squares of 20 cm. It uses two things from the hackathon data and nothing from the game's own files:

- **Where people stood.** The ability files hold exact 3D positions. We keep the moments when the player was not jumping or falling: from about 80,000 places on Abyss to 550,000 on Haven.
- **Who could shoot whom.** Every gun hit in the match files gives the place of the shooter and the person hit. They also add places where people stood.

From that:

| Part | How it is found |
|---|---|
| Floors and upper levels | Neighboring places with nearly the same height are one floor. Where two floors lie more than 1.7 m apart in the same spot, both are kept |
| Walls | A player can't get closer than about 42 cm to a wall, so a wall starts 42 cm past the last place where people stood |
| Empty places | A gap is only called solid when so many people walked around it that somebody would have stood there |
| Boxes | Small raised floors, and the solid rest of the block they stand on |
| Stairs and ramps | A steady slope, more than about 17 degrees. A ledge has two heights but no steady climb, so it isn't one |
| Openings and low walls | Parts of a wall that many shots passed, even when each recorded position is moved up to a metre |
| Open drops | Wide places without floor that many shots crossed, such as those on Abyss |

**Straight edges.** Measured edges are a little wavy, and real walls are straight. `core/straighten.py` follows every edge and fits straight lines to it. No wall moves more than about 60 cm from where it was measured, and about 1% of the squares change. Small raised blocks that are nearly rectangles become rectangles, stairs get even steps, and floors that differ by only a few centimetres become level. The check below was made after this step.

**Check.** On nine maps we drew a straight line for real gun kills from 60 matches (600 to 870 per map). A clear line was found for 57 to 68% with the recorded positions, and for 81 to 90% when the positions may be up to about a metre off. The feed reports positions with a delay, and kills through walls, smoke or doors count against it. The maps were built from the whole dataset, which includes these matches, so this checks that the shape makes sense. It is not a test on unseen data.

**What is our choice.** The data shows that there is an opening, not its exact size, so every opening has a 1 m sill and a top at about 2 m. Steps are 18 cm high. Walls are drawn at a height that keeps the view clear. Each map is dressed after the real place it is set in, such as Venice for Ascent and Thimphu for Haven. The buildings' roofs, chimneys, domes and machines, the plants, colors, time of day, rock and sky are our own decoration. They stand only where nobody can walk, and they never block a sight line in the blind spot check. The colors and texture of floors, walls and boxes are our own too.

**What can be wrong.** Ropes, doors that open and close, and thin objects aren't shown. Changes to a map between patches are mixed together. Edges are smoother where few people walked, mostly around the starting areas. Maps with fewer matches (Abyss, Breeze, Corrode, Fracture) are less exact than Haven or Lotus. A map without enough data uses a simple shape without boxes or stairs.

**Figures.** Every agent always wears the same outfit, so viewers can tell players apart. The outfits are our own inventions and don't copy the game's characters; only their colors are picked to match the agent. What glows on a figure has the color of its side. Players hold the kind of weapon the data says they had: the largest one they carried, or the one they fired in a kill. From far away they are drawn at three times life size so they can be seen.

**Bullets.** A bullet lands at the moment the data gives for the hit, and a player only falls once the last one has landed. Real bullets arrive at once. We let them fly for up to 0.16 seconds, so the eye can follow them.

**Falls.** When a player dies, physics moves the body: joints, gravity, the floor and the walls. The data gives the place, the time, the direction of the shot and the weapon. It doesn't say where the body was hit or how it fell, so the fall itself is only there for the picture. The same kill always falls the same way.

**Picture.** Light is calculated in high dynamic range and fitted to a normal screen. Surfaces, clouds and figures are computed by the app, and no picture files are used. On "Graphics: auto", the app lowers sharpness and soft shade when a computer can't keep up.

## Limits

- GRID records where a player **stood**, not where an ability landed.
- A player who holds an angle quietly, without a kill, death or cast, isn't seen.
- The maps are measured from play, not copied from the game, so small objects can be missing or a little out of place.
- In VCT Americas 2025, positions are sampled once per second, so they are less exact.
- Habits describe the past. Teams change, and small samples are only hints. Only the advice about traps is calculated from results. The other suggestions are general advice.
