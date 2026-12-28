"""Tests for the data-backed answers, compositions and filters. All data here is invented."""
import csv
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.answers import aims_at, answers  # noqa: E402
from app.brief import brief  # noqa: E402
from app.operator_profile import profile  # noqa: E402
from app.utility import Store  # noqa: E402
from core.parse_match import ABILITY_COLS, KILL_COLS, LOADOUT_COLS, ROUND_COLS  # noqa: E402

TRAPS, SPOT = "Traps and placed utility", {"x": 5000, "y": 0}


def store(folder):
    """20 rounds: team T always traps (5000, 0). Cloud9 scouts it in 10 of them and wins 8; without, 2."""
    out = {"rounds": [], "kills": [], "abilities": [], "loadouts": []}
    for n in range(1, 21):
        b = {"series_id": "1", "session": "1", "game_id": "g", "map": "haven", "round": n, "patch": "p"}
        scouted = n <= 10
        c9_won = n <= 8 or n >= 19
        for team, name, side in (("T", "Trappers", "defender"), ("C", "Cloud9", "attacker")):
            out["rounds"].append(b | {"team_id": team, "team": name, "side": side, "buy_type": "full", "loadout_start": 0, "started_at": f"{n:02}",
                                      "money_start": 20000, "loadout_value": 24000, "won": int(c9_won == (team == "C")), "event": "VCT Americas"})
        for pid, team, agent, gun in (("t1", "T", "cypher", "vandal"), ("t2", "T", "jett" if n <= 12 else "chamber", "operator"), ("c1", "C", "sova", "vandal")):
            out["loadouts"].append(b | {"player_id": pid, "player": pid, "team_id": team, "agent": agent, "weapons": gun})
        out["abilities"].append(b | {"player_id": "t1", "player": "t1", "team_id": "T", "side": "defender", "agent": "cypher", "ability": "trapwire",
                                     "x": 5000, "y": 0, "seconds_into_round": "", "aim_x": 1, "aim_y": 0, "aim_z": 0})
        out["abilities"].append(b | {"player_id": "c1", "player": "c1", "team_id": "C", "side": "attacker", "agent": "sova", "ability": "recon-bolt",
                                     "x": 2500, "y": 0, "seconds_into_round": 12, "aim_x": 1 if scouted else -1, "aim_y": 0, "aim_z": 0})
    folder.mkdir(parents=True, exist_ok=True)
    for (name, rows), cols in zip(out.items(), (ROUND_COLS, KILL_COLS, ABILITY_COLS, LOADOUT_COLS)):
        with open(folder / f"{name}.csv", "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, cols, extrasaction="ignore")
            w.writeheader()
            w.writerows(rows or [dict.fromkeys(cols, "")])
    return Store(folder)


def test_aiming():
    def cast(x, y, ax, ay):
        return {"x": x, "y": y, "aim": (ax, ay)}
    assert aims_at(cast(2500, 0, 1, 0), SPOT) and aims_at(cast(2500, 0, 1, 0.2), SPOT)
    assert not aims_at(cast(2500, 0, 1, 0.5), SPOT)   # too far to the side
    assert not aims_at(cast(0, 0, 1, 0), SPOT)        # too far away
    assert not aims_at(cast(2500, 0, None, None), SPOT)
    assert aims_at(cast(4800, 0, -1, 0), SPOT)        # already standing there


def test_what_beat_the_trap(tmp_path):
    a = answers(store(tmp_path), "T", "haven", TRAPS, SPOT)
    assert (a["rounds"], a["won"]) == (20, 10)
    assert a["best"] == {"tool": "Recon", "ability": "recon-bolt", "won": 8, "of": 10, "rest_won": 2, "rest_of": 10}
    assert (a["lineup"]["team"], a["lineup"]["players"], a["lineup"]["rounds"], a["lineup"]["x"]) == ("Cloud9", ["c1"], 10, 2500)


def test_no_answer_when_nothing_helped(tmp_path):
    s = store(tmp_path)
    for i in s.rounds.values():
        i["won"] = False
    assert answers(s, "T", "haven", TRAPS, SPOT)["best"] is None


def test_brief_knows_our_own_team(tmp_path):
    s = store(tmp_path)
    theirs, ours = (brief(s, [], {"team": t, "map": "haven"}) for t in "TC")
    assert theirs["us"] is False and theirs["points"][0]["answers"]["best"]["tool"] == "Recon"
    assert ours["us"] is True
    assert [t["us"] for t in s.options()["teams"]] == [True, False]


def test_composition_filter(tmp_path):
    s = store(tmp_path)
    r = s.query({"team": "T", "map": "haven", "category": TRAPS})
    assert r["comps"] == [{"value": "cypher;jett", "count": 12}, {"value": "chamber;cypher", "count": 8}]
    one = s.query({"team": "T", "map": "haven", "category": TRAPS, "comp": "chamber;cypher"})
    assert (one["rounds"], len(one["casts"]), len(one["comps"])) == (8, 8, 2)


def test_operator_filters(tmp_path):
    s = store(tmp_path)
    r = profile(s, {"team": "T", "agent": "chamber"})
    assert (r["rounds"], r["held"]) == (8, 8)
    assert r["choices"]["agent"] == [{"value": "jett", "count": 12}] + [{"value": "chamber", "count": 8}]
    assert profile(s, {"team": "T", "player": "t1"})["held"] == 0


def test_attackers_start_is_not_a_spot(tmp_path):
    s = store(tmp_path)
    for c in s.casts:
        if c["info"]["side"] == "attacker":
            c["seconds"] = 1
    r = s.query({"team": "C", "map": "haven", "category": "Recon"})
    assert len(r["casts"]) == 20 and r["spots"] == []
