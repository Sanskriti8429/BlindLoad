"""How to beat a trapped spot, from what attackers did in real matches.

GRID does not say where an ability landed. So an ability counts as "used on the
spot" when the player stood within 40 m and was aiming at it (within 15 degrees).
That is an estimate, and win rates show what went together, not what caused it.
"""
import math
from collections import Counter

from app.utility import SPOT_RADIUS, find_spots

REACH, ANGLE = 4000, math.cos(math.radians(15))
TOOLS = ("Recon", "Flashes", "Damage and stall", "Smokes")
ENOUGH = 5  # rounds with and without the answer before we compare them


def aims_at(cast, spot):
    dx, dy = spot["x"] - cast["x"], spot["y"] - cast["y"]
    far = math.hypot(dx, dy)
    if far <= SPOT_RADIUS:
        return True
    ax, ay = cast["aim"]
    if far > REACH or ax is None or ay is None or not math.hypot(ax, ay):
        return False
    return (ax * dx + ay * dy) / (math.hypot(ax, ay) * far) >= ANGLE


def answers(store, team, map_name, kind, spot):
    """What attackers used on this spot in the rounds when it was trapped, and how often they won."""
    trapped = {c["round"] for c in store.casts if c["info"]["team"] == team and c["info"]["map"] == map_name
               and c["info"]["side"] == "defender" and c["category"] == kind
               and math.hypot(c["x"] - spot["x"], c["y"] - spot["y"]) <= SPOT_RADIUS}
    rivals = {}  # the attackers' side of those same rounds
    short = {k[:4] for k in trapped}
    for k, i in store.rounds.items():
        if k[:4] in short and k not in trapped and i["team"] != team:
            rivals[k] = i["won"]
    used, names, ours = {t: set() for t in TOOLS}, {t: Counter() for t in TOOLS}, {t: [] for t in TOOLS}
    for c in store.casts:
        i = c["info"]
        if c["category"] not in used or c["seconds"] is None or i["map"] != map_name or i["side"] != "attacker":
            continue
        rival, own = c["round"] in rivals, store.is_us(i["team"]) and i["team"] != team
        if (rival or own) and aims_at(c, spot):
            if rival:
                used[c["category"]].add(c["round"])
                names[c["category"]][c["ability"]] += 1
            if own:
                ours[c["category"]].append(c)
    tried = []
    for tool, rounds in used.items():
        rest = set(rivals) - rounds
        if len(rounds) >= ENOUGH and len(rest) >= ENOUGH:
            tried.append({"tool": tool, "ability": names[tool].most_common(1)[0][0],
                          "won": sum(rivals[k] for k in rounds), "of": len(rounds),
                          "rest_won": sum(rivals[k] for k in rest), "rest_of": len(rest)})
    # judge small samples carefully: pull every rate towards the average for this spot
    average = sum(rivals.values()) / len(rivals) if rivals else 0
    tried.sort(key=lambda t: -(t["won"] + 10 * average) / (t["of"] + 10))
    best = next((t for t in tried if t["won"] / t["of"] > t["rest_won"] / t["rest_of"] + 0.05), None)

    lineup = None  # where Cloud9 already does this from
    order = ([best["tool"]] if best else []) + [t for t in TOOLS if not best or t != best["tool"]]
    for tool in order:
        places = find_spots(ours[tool], len({c["round"] for c in ours[tool]}), top=1, least=2)
        if places:
            p = places[0]
            lineup = {"tool": tool, "team": store.team_names[ours[tool][0]["info"]["team"]], **{
                n: p[n] for n in ("x", "y", "rounds", "ability", "agent", "players", "when")}}
            break
    return {"rounds": len(rivals), "won": sum(rivals.values()), "best": best, "tried": tried, "lineup": lineup}
