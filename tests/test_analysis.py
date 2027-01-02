"""Tests for the match analysis. All data here is invented."""
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.analysis import Analyst, band  # noqa: E402
from app.match import merged  # noqa: E402
from test_coach import league  # noqa: E402

from app.coach import Coach  # noqa: E402


class Games:
    """Only what the analysis needs from a match."""
    def __init__(self, store):
        self.games, self.kills = defaultdict(lambda: defaultdict(list)), defaultdict(list)
        for key in store.rounds:
            self.games["|".join(key[:3])][int(key[3])].append(key)
        for r in store.kills:
            self.kills[(r["series_id"], r["session"], r["game_id"], r["round"])].append(r)

    def round(self, gid, n):
        rows = self.kills[self.games[gid][n][0][:4]]
        return {"kills": [{"t": float(r["seconds_into_round"]), "victim": r["victim_id"]} for r in rows]}


def ready():
    store = league()
    store.casts_by_round, store.hits, store.has_hits = defaultdict(list), defaultdict(list), True
    store.team_names = {"R": "Red", "B": "Blue"}
    for info in store.rounds.values():
        info |= {"value": 1000, "win_type": "opponentEliminated", "buy": "full", "kit": {p: (50, {"curveball": 1}, {"curveball": 1}) for p in info["guns"]},
                 "guns": {p: (p, "jett", ["vandal"]) for p in info["guns"]}}
    first = next(iter(store.rounds))[:4]
    store.hits[first] = [hit(5, "r1", "b0", 60, 40), hit(19.8, "r0", "b0", 20, 20), hit(19.9, "b0", "r0", 40, 60, "body"), hit(20, "r0", "b0", 20, 0, "head")]
    return store, Analyst(store, Games(store), Coach(store)), "|".join(first[:3]), int(first[3])


def hit(t, by, on, damage, health, part="body", source="vandal"):
    return {"t": t, "by": by, "on": on, "x": 0, "y": 0, "x2": 0, "y2": 0, "source": source, "part": part, "damage": damage, "health": health}


def test_a_fight_is_told_hit_by_hit():
    _, a, gid, n = ready()
    r = a.round(gid, n)
    f = r["fights"][0]
    assert (f["killer"], f["victim"], f["dealt"], f["back"], f["entry"], f["left_health"]) == ("r0", "b0", 40, 40, 40, 60)
    assert len(f["hits"]) == 3 and f["took"] == 0.2 and f["first"] == "r0"  # the old hit belongs to another fight
    assert any(c["what"] == "Don't take the next fight hurt" for c in f["could"]) and len(f["could"]) <= 3
    assert "Hit the head" in f["worked"]
    assert f["left"] == ["curveball"] and f["numbers"] == [5, 5]


def test_the_round_adds_up():
    _, a, gid, n = ready()
    r = a.round(gid, n)
    assert r["line"][0]["t"] == 0 and len(r["line"]) == 1 + len(r["fights"]) and all(0 <= q["p"] <= 1 for q in r["line"])
    assert r["story"]["opening"]["killer"] == "r0" and r["story"]["turn"]["gain"] > 0
    assert next(p for p in r["players"] if p["id"] == "r0")["parts"] == [1, 1, 0]
    losers = {p["id"] for p in r["players"] if p["team"] != r["teams"][r["winner"]]["id"]}
    assert all(r["fights"][f["i"]]["victim"] in losers for f in r["story"]["fixes"])


def test_the_match_sums_its_rounds():
    _, a, gid, _ = ready()
    m = a.match(gid)
    rounds = [a.round(gid, n) for n in a.matches.games[gid]]
    assert sum(p["kills"] for p in m["players"]) == sum(len(r["fights"]) for r in rounds)
    assert sum(t["opened"] for t in m["teams"]) == len(rounds)
    assert a.match("nothing") is None


def test_poison_becomes_one_line():
    burn = [hit(t / 2, "a", "b", 5, 100 - 5 * t, "general", "snake-bite") for t in range(1, 5)]
    got = merged([*burn, hit(9, "a", "b", 5, 70, "general", "snake-bite"), hit(9.1, "a", "b", 40, 30), hit(9.2, "a", "b", 40, 0)])
    assert [h["damage"] for h in got] == [20, 5, 40, 40] and got[0]["health"] == 80
    assert [band(m) for m in (5, 10, 25, 60)] == [0, 1, 2, 3]
