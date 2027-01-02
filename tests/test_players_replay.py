"""Tests for player profiles and replay insights. All data here is invented."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.players import Players, role  # noqa: E402
from app.replay import clean, review  # noqa: E402
from test_operator_profile import store  # noqa: E402


def test_profile_counts(tmp_path):
    p = Players(store(tmp_path))
    me = p.profile({"player": "p1", "map": "haven", "side": "defender"})
    assert (me["rounds"], me["kills"], me["deaths"], me["first_kills"], me["sniper"]) == (4, 2, 0, 1, 2)
    assert (me["role"], me["style"], me["agent"]) == ("Duelist", "Sniper", "Jett")
    assert [m["kind"] for m in me["marks"]] == ["kill", "kill"]
    other = p.profile({"player": "p2", "map": "haven"})
    assert (other["deaths"], other["first_deaths"]) == (1, 1)
    assert p.profile({"player": "nobody"}) is None and p.profile({"player": "p1", "side": "attacker"}) is None


def test_lineup(tmp_path):
    p = Players(store(tmp_path))
    team = p.lineup({"team": "A", "map": "haven", "side": "defender"})
    assert {x["name"] for x in team["players"]} == {"p1", "p2"}
    assert p.lineup({"team": "A", "map": "nowhere"}) is None


def test_roles():
    assert (role("KAY/O"), role("killjoy"), role("someone new")) == ("Initiator", "Sentinel", "")


def moment(kind="death", x=3000, y=0, t=10, side="defender", why=""):
    return {"kind": kind, "side": side, "x": x, "y": y, "t": t, "why": why}


def test_repeated_deaths_and_reasons(tmp_path):
    p = Players(store(tmp_path))
    rows = [moment(t=10, why="Went in alone"), moment(x=3300, t=60, why="Went in alone"), moment(x=9000, t=90, why="Lost a fair fight"),
            moment(side="attacker", t=95), moment("kill", t=120)]
    r = review(p, {"map": "haven", "moments": json.dumps(rows)})
    assert (r["kills"], r["deaths"]) == (1, 4)
    assert [(g["n"], g["side"], g["times"]) for g in r["repeats"]] == [(2, "defender", [10, 60])]
    assert (r["why"]["what"], r["why"]["n"], r["why"]["of"]) == ("Went in alone", 2, 3)
    assert r["moments"][0]["pros"]["won"] == 1  # one pro kill was made from this place
    assert r["sides"]["attacker"] == {"kills": 0, "deaths": 1}


def test_a_fight_without_a_place_still_counts(tmp_path):
    lost = moment(t=5) | {"x": None, "y": None, "us": 4, "them": 5, "mates": [], "foes": []}
    r = review(Players(store(tmp_path)), {"map": "haven", "moments": json.dumps([lost, lost, moment(t=50)])})
    assert r["deaths"] == 3 and r["repeats"] == [] and r["moments"][0]["where"] == ""


def test_bad_input_is_refused(tmp_path):
    p = Players(store(tmp_path))
    assert clean("not json") is None and clean('[{"kind": "death"}]') is None and clean("5") is None
    assert clean(json.dumps([moment() | {"kind": "other"}])) == []
    assert review(p, {"map": "nowhere", "moments": "[]"}) is None
