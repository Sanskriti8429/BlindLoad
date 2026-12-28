"""Tests for match replays. All data here is invented."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.match import Matches, clear, route_between  # noqa: E402
from app.players import Players  # noqa: E402
from app.utility import Track  # noqa: E402
from test_operator_profile import store  # noqa: E402

# a wall between two rooms, with a gap at the top
ROOM = {(x, y) for x in range(20) for y in range(20)} - {(10, y) for y in range(18)}


def test_walks_around_walls():
    assert not clear(ROOM, (2, 2), (17, 2))
    corners = route_between(ROOM, (0, 250, 250), (5, 1750, 250))
    assert corners and max(y for _, y in corners) >= 1800
    points = [(2, 2)] + [(int(x // 100), int(y // 100)) for x, y in corners] + [(17, 2)]
    assert all(clear(ROOM, a, b) for a, b in zip(points, points[1:]))
    assert route_between(ROOM, (0, 250, 250), (5, 250, 1750)) == []  # nothing in the way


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
    assert p1["path"][0] == [0, 0, 0] and p1["path"][-1] == [10, 3000, 0]  # known start, and the kill at 10 s
    times = [q[0] for q in p1["path"]]
    assert times == sorted(times)
    assert (r["kills"][0]["killer"], r["kills"][0]["metres"]) == ("p1", 20)


def test_dead_players_stop(tmp_path):
    m = matches(tmp_path)
    m.store.tracks[("1", "1", "g", "3", "p2")] = Track("0,900,0;50,9000,9000")  # a position from after their death
    p2 = next(p for p in m.round("1|1|g", 3)["players"] if p["id"] == "p2")
    assert p2["died"] == 30 and p2["path"][-1] == [30, 0, 0]
