"""Tests for the coach. All data here is invented."""
import random
import sys
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.coach import FAR, MISTAKES, Coach, Logistic, count, learn, where_at  # noqa: E402
from app.replay import seen  # noqa: E402

RED, BLUE = [f"r{i}" for i in range(5)], [f"b{i}" for i in range(5)]


def league(rounds=260, seed=1):
    """Rounds in which blue players die. Somebody close answers, somebody far away doesn't."""
    rnd, store = random.Random(seed), SimpleNamespace(rounds={}, kills=[], casts=[], tracks={}, moments={})
    for n in range(rounds):
        key = (f"s{n // 20}", "1", "g", str(n + 1))
        near, blue_wins = rnd.random() < 0.5, rnd.random() < 0.5
        for team, side, people in (("R", "attacker", RED), ("B", "defender", BLUE)):
            store.rounds[(*key, team)] = {"team": team, "side": side, "won": (team == "B") == blue_wins, "map": "haven", "league": "x", "guns": {p: (p, "jett", []) for p in people}}
        for i, p in enumerate(BLUE):
            store.tracks[(*key, p)] = [(0, 0, 0)] if i == 0 else [(0, 300 * i if near else 4000 + 100 * i, 0)]
        for i, p in enumerate(RED):
            store.tracks[(*key, p)] = [(0, 0, 1000 + 2000 * i)]
        def kill(t, a, v, ax, ay, vx, vy):
            store.kills.append({"series_id": key[0], "session": "1", "game_id": "g", "round": key[3], "seconds_into_round": str(t), "weapon": "vandal", "map": "haven",
                                "killer_id": a, "victim_id": v, "killer_team_id": a[0].upper(), "victim_team_id": v[0].upper(), "killer_x": ax, "killer_y": ay, "victim_x": vx, "victim_y": vy})
        kill(20, "r0", "b0", 0, 1000, 0, 0)
        if rnd.random() < (0.8 if near else 0.1):
            kill(22, "b1", "r0", 300, 0, 0, 1000)
        for i in range(1, 5):  # one side is wiped out
            kill(40 + i, *(("b1", f"r{i}") if blue_wins else ("r1", f"b{i}")), 0, 0, 100, 0)
    return store


def test_facts_about_a_death():
    deaths, moments, good = learn(league(4))
    e = deaths[0]
    assert (e["us"], e["them"], e["side"], e["after"]) == (5, 5, "defender", None) and len(e["mates"]) == 4 and len(e["foes"]) == 5
    assert e["foes"][0] == 10 and (e["mates"][0] > FAR) == MISTAKES["alone"](e)
    assert where_at([(0, 0, 0), (10, 540, 0)], 5) == (0, 0) and where_at([(0, 0, 0), (10, 540, 0)], 99) == (540, 0)  # waits, then runs


def test_learns_that_a_near_teammate_answers():
    c = Coach(league())
    assert c.train()
    alone = {"us": 5, "them": 5, "side": "defender", "post": False, "mates": [41, 42, 43, 44], "foes": [10, 30, 50, 70, 90], "traded": False, "after": None, "moved": 99, "sure": True, "used": None, "cast": None}
    got = c.explain(alone)
    assert got["trade"] < 0.3 < got["trade_close"] and "alone" in got["wrong"]
    assert 0 <= got["after"] <= 1 and c.win(0, 3, "defender", False) == 0 and c.win(3, 0, "defender", False) == 1
    assert abs(c.win(3, 2, "attacker", False) + c.win(2, 3, "defender", False) - 1) < 1e-9


def test_habits_need_enough_deaths_and_a_clear_difference():
    c = Coach(league())
    c.train()
    def death(t, far, after=None):
        return {"kind": "death", "t": t, "x": 0, "y": 0, "us": 4, "them": 4, "side": "defender", "post": False, "mates": [40 if far else 5], "foes": [9], "traded": False, "after": after, "moved": 0.5, "sure": True, "used": 1, "cast": 30}
    few = c.review([death(i, True) for i in range(3)])
    assert few["habits"] == [] and not few["enough"]
    many = c.review([death(i * 100, True, 1.5 if i < 9 else None) for i in range(12)])
    assert many["habits"][0]["clear"] and "stayed" in [h["name"] for h in many["habits"]]
    assert "untraded" not in [h["name"] for h in many["habits"]] or "alone" not in [h["name"] for h in many["habits"]]  # the same thing isn't said twice
    assert c.review([{"kind": "death", "t": 1, "x": 0, "y": 0, "side": "defender"}])["deaths"] == 0  # marked by hand: no facts, no guesses


def test_abilities_and_kinds_of_kills():
    store = league(4)
    store.casts = [{"player_id": "b0", "seconds": 18.5, "x": 0, "y": 0, "round": ("s0", "1", "g", "1", "B")}]
    deaths, _, good = learn(store)
    assert (deaths[0]["used"], deaths[0]["cast"]) == (1, 1.5) and MISTAKES["casting"](deaths[0]) and not MISTAKES["unused"](deaths[0])
    other = next(e for e in deaths if e["round"][3] == "2")
    assert MISTAKES["unused"](other) and not MISTAKES["casting"](other)
    assert good[0]["opening"] and not good[1]["opening"]
    c = Coach(league())
    c.train()
    kill = {"kind": "kill", "t": 1, "x": 0, "y": 0, "us": 5, "them": 5, "side": "defender", "post": False, "mates": [], "foes": [], "traded": None, "after": None, "moved": 99, "sure": True, "used": 1, "cast": 3, "trade": False, "head": True}
    got = c.review([kill, kill | {"us": 4, "them": 3, "used": None, "cast": None, "trade": True, "head": False}])
    assert got["shape"]["opening"]["n"] == 1 and got["shape"]["setup"] == {"n": 1, "of": 1, "usual": 0.0} and got["shape"]["head"] == {"n": 1, "of": 2} and got["shape"]["trade"]["n"] == 1
    assert got["won"] > 0


def test_too_little_data_means_no_coach():
    assert Coach(league(6)).review([]) is None


def test_count_leaves_out_what_cannot_be_told():
    last = {"us": 1, "mates": [], "traded": None}
    assert count([last], MISTAKES["alone"]) == (0, 0) and count([last], MISTAKES["untraded"]) == (0, 0)


def test_facts_from_the_page_are_checked():
    assert seen({"kind": "death"}) == {}
    got = seen({"us": 9, "them": -2, "mates": [30, 4, 9999], "foes": None, "traded": None, "after": 2, "moved": 1})
    assert (got["us"], got["them"], got["mates"], got["foes"], got["traded"], got["after"]) == (5, 0, [4, 30], [], None, 2)


def test_logistic_finds_the_direction():
    m = Logistic().fit([[i] for i in range(40)], [i > 20 for i in range(40)])
    assert m.predict([5])[0] < 0.2 < 0.8 < m.predict([35])[0]


def test_ability_habits_are_judged_by_the_role_that_does_it_most():
    c = Coach(league())
    assert c.train() and all(c.fair[k] >= c.usual[k] for k in MISTAKES) and c.fair["alone"] == c.usual["alone"]
