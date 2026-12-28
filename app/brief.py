"""The scouting brief: the few things worth knowing about a team on one map.

Every point says how often it happened, out of how many rounds, and how often
other teams do the same, so a common habit is not mistaken for a special one.
"""
import math

from app.operator_profile import profile
from app.utility import CATEGORIES, SPOT_RADIUS

ENOUGH = 8  # rounds needed before a point is worth making
WORTH_SAYING = 0.2  # a spot used less often than this is not a habit


def spot_point(store, team, map_name, side, kind):
    """The place this team uses one type of utility most, compared with other teams."""
    q = store.query({"team": team, "map": map_name, "side": side, "category": kind})
    if q["rounds"] < ENOUGH or not q["spots"]:
        return None
    if q["spots"][0]["rounds"] < WORTH_SAYING * q["rounds"]:
        return None
    spot, agents = q["spots"][0], {c[5] for c in q["casts"]}
    others = {k for k, i in store.rounds.items() if i["map"] == map_name and i["side"] == side
              and i["team"] != team and i["agents"] & agents}
    same = {c["round"] for c in store.casts if c["round"] in others and c["category"] == kind
            and math.hypot(c["x"] - spot["x"], c["y"] - spot["y"]) <= SPOT_RADIUS}
    return {"type": "spot", "side": side, "kind": kind, "spot": spot, "n": spot["rounds"], "of": spot["of"],
            "others": {"n": len(same), "of": len(others)}, "casts": q["casts"]}


def operator_point(store, team, map_name):
    mine = profile(store, {"team": team, "map": map_name, "buy": "full"})
    if mine["rounds"] < ENOUGH:
        return None
    rest = [i for i in store.rounds.values() if i["map"] == map_name and i["buy"] == "full" and i["team"] != team]
    held = sum(any("operator" in guns for _, _, guns in i["guns"].values()) for i in rest)
    return {"type": "operator", "n": mine["held"], "of": mine["rounds"], "who": mine["players"][0] if mine["players"] else None,
            "others": {"n": held, "of": len(rest)}}


def money_point(examples, team):
    """How often a team still buys after losing a round (pistol rounds left out). All maps."""
    def count(rows):
        return {"n": sum(e["label"] != "save" for e in rows), "of": len(rows)}
    after_loss = [e for e in examples if not e["won_last"] and not e["after_pistol"]]
    mine = count([e for e in after_loss if e["row"]["team_id"] == team])
    if mine["of"] < ENOUGH:
        return None
    return {"type": "money", **mine, "others": count([e for e in after_loss if e["row"]["team_id"] != team])}


def brief(store, examples, f):
    team, map_name = f.get("team"), f.get("map")
    if team not in store.team_names or map_name not in store.ground:
        return None
    mine = [k for k, i in store.rounds.items() if i["team"] == team and i["map"] == map_name]
    traps, recon, smokes, flashes = (list(CATEGORIES)[i] for i in (0, 1, 2, 3))
    points = [
        spot_point(store, team, map_name, "defender", traps) or spot_point(store, team, map_name, "defender", recon),
        spot_point(store, team, map_name, "attacker", smokes) or spot_point(store, team, map_name, "attacker", flashes),
        operator_point(store, team, map_name), money_point(examples, team)]
    points = [p for p in points if p]
    casts = [c for p in points for c in p.pop("casts", [])]
    return {"points": points, "casts": casts, "rounds": len(mine), "matches": len({k[0] for k in mine}),
            "won": sum(store.rounds[k]["won"] for k in mine), "floor": store.ground[map_name],
            "spot_radius": SPOT_RADIUS, "aim_ok": store.aim_ok}
