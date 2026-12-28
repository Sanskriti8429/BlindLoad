"""Tests for the Operator profile. All data here is invented."""
import csv
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.operator_profile import profile  # noqa: E402
from app.utility import Store  # noqa: E402
from core.parse_match import ABILITY_COLS, KILL_COLS, LOADOUT_COLS, ROUND_COLS  # noqa: E402


def store(folder, setup=60):
    """Four defending rounds: p1 holds the Operator in 1 and 2, p2 in 3, nobody in 4."""
    out = {"rounds": [], "kills": [], "abilities": [], "loadouts": []}
    held = {1: "p1", 2: "p1", 3: "p2"}
    for n in range(1, 5):
        b = {"series_id": "1", "session": "1", "game_id": "g", "map": "haven", "round": n, "patch": "10.0"}
        for team, side in (("A", "defender"), ("B", "attacker")):
            out["rounds"].append(b | {"team_id": team, "team": team, "side": side, "buy_type": "full",
                                      "loadout_start": 0, "won": int((team == "A") == (n < 3))})
        for p in ("p1", "p2"):
            out["loadouts"].append(b | {"player_id": p, "player": p, "team_id": "A", "agent": "Jett",
                                        "weapons": "ghost;operator" if held.get(n) == p else "vandal"})
        k = b | {"killer_team_id": "A", "victim_team_id": "B", "victim_id": "b1", "victim_x": 5000, "victim_y": 0}
        if n == 1:  # forward opening kill
            out["kills"].append(k | {"occurred_at": "T1", "seconds_into_round": 10, "weapon": "operator",
                                     "killer_id": "p1", "killer": "p1", "killer_x": 3000, "killer_y": 0})
        if n == 2:  # kill from home, after another kill
            out["kills"].append(k | {"occurred_at": "T1", "seconds_into_round": 5, "weapon": "vandal", "killer_id": "p2"})
            out["kills"].append(k | {"occurred_at": "T2", "seconds_into_round": 12, "weapon": "operator",
                                     "killer_id": "p1", "killer": "p1", "killer_x": 100, "killer_y": 0})
        if n == 3:  # the holder dies first, then a team-mate uses the gun
            out["kills"].append(b | {"occurred_at": "T1", "seconds_into_round": 30, "weapon": "vandal", "killer_id": "b1",
                                     "killer_team_id": "B", "victim_team_id": "A", "victim_id": "p2", "victim": "p2",
                                     "victim_x": 0, "victim_y": 0})
            out["kills"].append(k | {"occurred_at": "T2", "seconds_into_round": 50, "weapon": "operator", "killer_id": "p1"})
    out["abilities"] = [out["rounds"][0] | {"player_id": "p9", "player": "p9", "agent": "Sage", "ability": "barrier-orb",
                                            "x": i, "y": 0, "seconds_into_round": ""} for i in range(setup)]
    folder.mkdir(parents=True, exist_ok=True)
    for (name, rows), cols in zip(out.items(), (ROUND_COLS, KILL_COLS, ABILITY_COLS, LOADOUT_COLS)):
        with open(folder / f"{name}.csv", "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, cols, extrasaction="ignore")
            w.writeheader()
            w.writerows(rows)
    return Store(folder)


QUESTION = {"map": "haven", "team": "A", "side": "defender"}


def test_possession(tmp_path):
    r = profile(store(tmp_path), QUESTION)
    assert (r["held"], r["rounds"]) == (3, 4)
    assert [(p["player"], p["rounds"]) for p in r["players"]] == [("p1", 2), ("p2", 1)]
    assert r["changes"] == {"n": 1, "of": 2}
    assert r["full_with"] == {"won": 2, "of": 3} and r["full_without"] == {"won": 0, "of": 1}


def test_kills_and_openings(tmp_path):
    r = profile(store(tmp_path), QUESTION)
    assert (r["kills"], r["later"], r["opening_kills"], r["opening_deaths"]) == (3, 1, 1, 1)
    assert sorted(m["kind"] for m in r["marks"]) == ["death", "kill", "kill"]


def test_forward_share_by_time(tmp_path):
    assert profile(store(tmp_path), QUESTION)["forward"] == [
        {"time": "early", "forward": 1, "of": 2}, {"time": "mid", "forward": 0, "of": 1},
        {"time": "late", "forward": 0, "of": 0}]


def test_forward_needs_enough_data_and_defence(tmp_path):
    s = store(tmp_path, setup=5)
    assert profile(s, QUESTION)["forward"] == [] and "Parse more" in profile(s, QUESTION)["forward_note"]
    assert profile(s, {"team": "A"})["marks"] == []


def test_unknown_gun_falls_back(tmp_path):
    s = store(tmp_path)
    assert profile(s, QUESTION | {"weapon": "nonsense"})["held"] == 3
    assert profile(s, QUESTION | {"weapon": "odin"})["held"] == 0
