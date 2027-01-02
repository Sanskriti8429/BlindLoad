"""Insights from a player's own recording, compared with what professionals did.

The page reads each kill and death from the recording, or the player marks them.
The video itself stays in the browser and is never sent here.
"""
import json
import math
from collections import Counter

NEAR = 600     # pros within 6 m of the same place count as the same fight
TOGETHER = 800 # deaths within 8 m are the same habit
ENOUGH = 8     # pro fights needed before we compare


def clean(raw):
    out = []
    try:
        rows = json.loads(raw or "[]")
        for m in rows[:150]:
            if m["kind"] in ("kill", "death") and m["side"] in ("attacker", "defender"):
                x, y = (None, None) if m.get("x") is None and m.get("us") is not None else (float(m["x"]), float(m["y"]))  # the coach can work without the place
                t = float(m["t"])
                if all(math.isfinite(v) for v in (x, y, t) if v is not None):
                    out.append({"kind": m["kind"], "side": m["side"], "x": x, "y": y, "t": t, "why": str(m.get("why", ""))[:20]} | seen(m))
    except (ValueError, TypeError, KeyError):
        return None
    return out


def seen(m):
    """What the page read from the recording around this moment, if it could: who was alive, and how far away."""
    if m.get("us") is None or m.get("them") is None:
        return {}
    near = lambda name: sorted(float(d) for d in (m.get(name) or [])[:5] if 0 <= float(d) < 500)
    after = None if m.get("after") is None else float(m["after"])
    return {"us": min(5, max(1, int(m["us"]))), "them": min(5, max(0, int(m["them"]))), "post": bool(m.get("post")), "mates": near("mates"), "foes": near("foes"),
            "traded": None if m.get("traded") is None else bool(m["traded"]), "after": after, "moved": float(m.get("moved") or 0) if after is not None else 99, "sure": True,
            "used": None if m.get("used") is None else max(0, int(m["used"])), "cast": None if m.get("cast") is None else max(0.0, float(m["cast"])),
            "trade": bool(m.get("trade")), "head": bool(m.get("head")),
            "walked": None if m.get("walked") is None else min(60.0, max(0.0, float(m["walked"])))}


def pros_here(players, map_name, side, x, y):
    """How professionals did in fights from this place, on the same map and side."""
    won = lost = 0
    who = {}
    for book, is_kill in ((players.kills, True), (players.deaths, False)):
        for pid, rows in book.items():
            for e in rows:
                if e["info"]["map"] == map_name and e["info"]["side"] == side and math.hypot(e["x"] - x, e["y"] - y) <= NEAR:
                    won, lost = won + is_kill, lost + (not is_kill)
                    p = who.setdefault(pid, {"id": pid, "name": e["player"], "agent": e["agent"], "team_id": e["info"]["team"], "kills": 0, "deaths": 0})
                    p["kills" if is_kill else "deaths"] += 1
    best = max(who.values(), key=lambda p: (p["kills"] - p["deaths"], p["kills"]), default=None)
    return {"won": won, "of": won + lost, "best": best if best and best["kills"] >= 3 and best["kills"] > best["deaths"] else None}


def review(players, f, coach=None):
    moments, map_name = clean(f.get("moments")), f.get("map")
    if moments is None or map_name not in players.store.ground:
        return None
    for m in moments:
        if m["x"] is None:
            m["pros"], m["where"] = {"won": 0, "of": 0, "best": None}, ""
            continue
        m["pros"] = pros_here(players, map_name, m["side"], m["x"], m["y"])
        m["where"] = players.store.where(map_name, m["x"], m["y"])
    deaths = [m for m in moments if m["kind"] == "death"]
    left, repeats = [i for i, m in enumerate(deaths) if m["x"] is not None], []
    while left:
        def close(i):
            return [j for j in left if deaths[i]["side"] == deaths[j]["side"]
                    and math.hypot(deaths[i]["x"] - deaths[j]["x"], deaths[i]["y"] - deaths[j]["y"]) <= TOGETHER]
        group = max((close(i) for i in left), key=len)
        if len(group) < 2:
            break
        x, y = (sum(deaths[j][a] for j in group) / len(group) for a in "xy")
        side = deaths[group[0]]["side"]
        repeats.append({"x": round(x), "y": round(y), "n": len(group), "side": side, "times": sorted(deaths[j]["t"] for j in group),
                        "where": players.store.where(map_name, x, y), "pros": pros_here(players, map_name, side, x, y)})
        left = [j for j in left if j not in group]
    why = Counter(m["why"] for m in deaths if m["why"]).most_common(1)
    # places where pros usually lose too, and where the player already wins
    risky = [m for m in deaths if m["pros"]["of"] >= ENOUGH and m["pros"]["won"] / m["pros"]["of"] <= 0.42]
    return {"coach": coach.review(moments) if coach else None, "moments": moments, "kills": len(moments) - len(deaths), "deaths": len(deaths),
            "sides": {s: {"kills": sum(m["side"] == s and m["kind"] == "kill" for m in moments),
                          "deaths": sum(m["side"] == s and m["kind"] == "death" for m in moments)} for s in ("attacker", "defender")},
            "repeats": repeats[:3], "why": {"what": why[0][0], "n": why[0][1], "of": sum(bool(m["why"]) for m in deaths),
                                            "times": [m["t"] for m in deaths if m["why"] == why[0][0]]} if why else None,
            "risky": sorted(risky, key=lambda m: m["pros"]["won"] / m["pros"]["of"])[:3]}
