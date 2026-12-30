"""Tests for match replays. All data here is invented."""
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.match import Matches, Ways, best, join_marks  # noqa: E402
from app.players import Players  # noqa: E402
from app.utility import Track  # noqa: E402
from test_operator_profile import store  # noqa: E402



def ways(top=None, over=None):
    """A 40 x 40 square map of 20 cm squares with a wall across the middle and a gap at one end."""
    kind, low, high = np.ones((40, 40), np.uint8), np.zeros((40, 40)), np.full((40, 40), -32000)
    kind[:32, 20] = kind[:32, 19] = 3
    if top is not None:
        low[:, 24:] = top
    if over is not None:
        high[:, 30:] = over
    return Ways(np.array([0, 0]), 20, kind, low, high)


def test_walks_around_walls():
    w = ways()
    assert w.straight((100, 100), 0, (100, 700)) is None
    route = w.route((100, 100), 0, (100, 700))
    assert max(p[0] for p in route) >= 640 and route[0][:2] == (100, 100) and route[-1][:2] == (100, 700)
    assert w.route((100, 100), 0, (700, 100)) == [(100, 100, 0), (700, 100, 0)]


def test_two_floors_are_kept_apart():
    w = ways(over=400)
    assert (w.height(100, 700), w.height(100, 700, 390), w.height(100, 700, 10)) == (0, 400, 0)
    assert w.straight((100, 500), 0, (100, 700)) == 0  # walks under the upper floor, not onto it


def test_climbs_only_what_people_can_climb():
    assert ways(top=300).search((1, 1), 0, (1, 12)) is None
    assert ways(top=100).search((1, 1), 0, (1, 12))[-1][2] == 100


def test_old_positions_are_not_trusted():
    feed = [(0, 0, 0), (5, 0, 0), (5.5, 0, 0), (6, 500, 0), (20, 500, 0)]
    assert join_marks(feed, [], 99) == [(0, 0, 0), (6, 500, 0)]  # repeats say nothing new
    assert join_marks(feed, [(6.4, 450, 0)], 99) == [(0, 0, 0), (6.4, 450, 0)]  # the exact place wins


def matches(folder):
    s = store(folder)
    return Matches(s, Players(s))


def test_list_and_rounds(tmp_path):
    m = matches(tmp_path)
    g = m.list()["games"][0]
    assert (g["map"], g["rounds"], [t["won"] for t in g["teams"]]) == ("haven", 4, [2, 2])
    assert [r["round"] for r in m.rounds(g["id"])["rounds"]] == [1, 2, 3, 4]
    assert m.rounds("nope") is None and m.round("nope", 1) is None


def test_round_keeps_real_times_and_places(tmp_path):
    m = matches(tmp_path)
    s = m.store
    key = ("1", "1", "g", "1")
    s.tracks[(*key, "p1")] = Track("0,0,0;4,500,0")
    m.names["b1"] = "b1"
    r = m.round("1|1|g", 1)
    p1 = next(p for p in r["players"] if p["id"] == "p1")
    assert p1["path"][0] == [0, 0, 0, 0] and p1["path"][-1] == [10, 3000, 0, 0]  # known start, and the kill at 10 s
    times = [q[0] for q in p1["path"]]
    assert times == sorted(times)
    assert (r["kills"][0]["killer"], r["kills"][0]["metres"]) == ("p1", 20)


def test_dead_players_stop(tmp_path):
    m = matches(tmp_path)
    m.store.tracks[("1", "1", "g", "3", "p2")] = Track("0,900,0;50,9000,9000")  # a position from after their death
    p2 = next(p for p in m.round("1|1|g", 3)["players"] if p["id"] == "p2")
    assert p2["died"] == 30 and p2["path"][-1] == [30, 0, 0, 0]


def test_main_weapon_is_the_largest_one():
    assert best(["phantom", "shorty"]) == "phantom"
    assert best(["classic", "operator", "shorty"]) == "operator"
    assert best(["classic"]) == "classic" and best(["melee"]) == "" and best([]) == ""
