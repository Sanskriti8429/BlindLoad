"""BlindLoad Operator profile: who holds the Operator, how often, and where.

"Held" means a player had the gun when the buy phase ended. Positions come from
that player's kills with it, their deaths and their ability casts, because the
parsed tables do not track players between those moments.
"""
from collections import Counter, defaultdict

import numpy as np

from app.utility import FEW_ROUNDS, SPOT_RADIUS, find_spots, number, time_of, timeline

GUNS = ("operator", "odin", "marshal", "outlaw")
ENOUGH_SETUP = 60  # buy-phase casts needed before we trust the forward line


def forward_check(store, map_name):
    """Defenders cannot cross the barriers in the buy phase. So a spot more than
    5 m from everywhere any defender used an ability in the buy phase is 'forward'."""
    home = np.array([[c["x"], c["y"]] for c in store.casts if c["seconds"] is None
                     and c["info"]["map"] == map_name and c["info"]["side"] == "defender"], dtype=float)
    if len(home) < ENOUGH_SETUP:
        return None
    return lambda x, y: bool(np.hypot(home[:, 0] - x, home[:, 1] - y).min() > SPOT_RADIUS)


def profile(store, f):
    gun = f.get("weapon") if f.get("weapon") in GUNS else "operator"
    player, agent = f.get("player"), f.get("agent")
    def chosen(who):
        return (not player or who[0] == player) and (not agent or who[1] == agent)
    matching = {k: i for k, i in store.rounds.items() if store.fits(i, f)}
    owners = [who for i in matching.values() for who in i["guns"].values() if gun in who[2]]
    rounds = {k: i for k, i in matching.items() if any(chosen(who) for who in i["guns"].values())} if player or agent else matching
    holders = {k: {pid: who for pid, who in i["guns"].items() if gun in who[2] and chosen(who)} for k, i in rounds.items()}
    held = {k: h for k, h in holders.items() if h}
    full = [k for k, i in rounds.items() if i["buy"] == "full"]

    who, agents = Counter(), defaultdict(Counter)
    for h in held.values():
        for name, played, _ in h.values():
            who[name] += 1
            agents[name][played] += 1

    first = {}
    for r in store.kills:
        k = (r["series_id"], r["session"], r["game_id"], r["round"])
        if k not in first or r["occurred_at"] < first[k]["occurred_at"]:
            first[k] = r

    marks, seen = [], []  # what to draw, and where a holder was at a known time

    def add(kind, k, x, y, player, agent, seconds, x2=None, y2=None):
        if x is None or y is None:
            return
        marks.append({"kind": kind, "x": round(x), "y": round(y), "player": player, "round": int(k[3]),
                      "seconds": seconds, "x2": None if x2 is None else round(x2), "y2": None if y2 is None else round(y2)})
        if k in held and seconds is not None:
            seen.append({"round": k, "x": x, "y": y, "player": player, "agent": agent, "ability": "", "seconds": seconds})

    kills = opening_kills = opening_deaths = later = 0
    for r in store.kills:
        base = (r["series_id"], r["session"], r["game_id"], r["round"])
        k, v = base + (r["killer_team_id"],), base + (r["victim_team_id"],)
        seconds, opening = number(r["seconds_into_round"]), first[base] is r
        if k in rounds and r["weapon"] == gun and chosen((r["killer"], r["killer_agent"])):
            kills += 1
            opening_kills += opening
            later += r["killer_id"] not in holders[k]
            if r["killer_id"] in holders[k]:
                add("kill", k, number(r["killer_x"]), number(r["killer_y"]), r["killer"], r["killer_agent"], seconds,
                    number(r["victim_x"]), number(r["victim_y"]))
        if v in held and r["victim_id"] in held[v]:
            opening_deaths += opening
            add("death", v, number(r["victim_x"]), number(r["victim_y"]), r["victim"], r["victim_agent"], seconds)
    for c in store.casts:
        if c["round"] in held and c["player_id"] in held[c["round"]] and c["seconds"] is not None:
            add("seen", c["round"], c["x"], c["y"], c["player"], c["agent"], c["seconds"])

    # How forward, by time. One round counts once per time window.
    forward, note = [], "Choose one map and the defending side to see this."
    if f.get("map") and f.get("side") == "defender":
        check = forward_check(store, f["map"])
        note = "" if check else "Not enough buy-phase data on this map yet. Parse more matches."
        if check:
            for window in ("early", "mid", "late"):
                spots = defaultdict(bool)
                for s in seen:
                    if time_of(s["seconds"]) == window:
                        spots[s["round"]] |= check(s["x"], s["y"])
                forward.append({"time": window, "forward": sum(spots.values()), "of": len(spots)})

    # Does the gun change hands from one round to the next, within a half?
    pairs = changes = 0
    for k, h in held.items():
        n = int(k[3])
        after = held.get(k[:3] + (str(n + 1),) + k[4:])
        if after and n not in (12, 24):
            pairs += 1
            changes += not set(h) & set(after)

    without = [k for k in full if k not in held]
    return {
        "rounds": len(rounds), "held": len(held), "few": len(rounds) < FEW_ROUNDS,
        "matches": len({k[0] for k in rounds}),
        "full": {"held": sum(k in held for k in full), "of": len(full)},
        "players": [{"player": p, "rounds": n, "agents": [a for a, _ in agents[p].most_common(2)]}
                    for p, n in who.most_common(5)],
        "changes": {"n": changes, "of": pairs},
        "kills": kills, "later": later, "opening_kills": opening_kills, "opening_deaths": opening_deaths,
        "won": sum(rounds[k]["won"] for k in held),
        "full_with": {"won": sum(rounds[k]["won"] for k in full if k in held), "of": sum(k in held for k in full)},
        "full_without": {"won": sum(rounds[k]["won"] for k in without), "of": len(without)},
        "forward": forward, "forward_note": note,
        "choices": {n: [{"value": v, "count": c} for v, c in Counter(
            w[j] for w in owners if not other or w[1 - j] == other).most_common()]
            for j, (n, other) in enumerate((("player", agent), ("agent", player)))},
        "comps": store.comps(f),
        "timeline": timeline(m["seconds"] for m in marks),
        "marks": marks if f.get("map") else [],
        "spots": find_spots(seen, len(held)) if f.get("map") else [],
        "spot_radius": SPOT_RADIUS, "floor": store.ground.get(f.get("map"), []),
        "patches": sorted({i["patch"] for i in store.rounds.values() if i["patch"]
                           and store.fits(i, f, ("patch",))}),
    }
