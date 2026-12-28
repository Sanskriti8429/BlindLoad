"""Tests for the scouting brief. All data here is invented."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.brief import brief, money_point  # noqa: E402
from test_radar import make  # noqa: E402


def test_brief_points_and_comparison(tmp_path):
    radar = make(tmp_path, matches=5)
    b = brief(radar.store, radar.examples, {"team": "A", "map": "haven"})
    kinds = {p["type"]: p for p in b["points"]}
    spot = kinds["spot"]
    assert (b["rounds"], b["matches"], b["won"]) == (60, 5, 60)
    assert spot["side"] == "defender" and (spot["n"], spot["of"]) == (12, 60)  # one place per match
    assert spot["others"] == {"n": 0, "of": 0}  # nobody else defends here
    assert kinds["operator"]["n"] == kinds["operator"]["of"] and kinds["operator"]["who"]["player"] == "A"


def test_money_point_counts_buys_after_losses():
    def e(team, label, won_last=0, after_pistol=0):
        return {"row": {"team_id": team}, "label": label, "won_last": won_last, "after_pistol": after_pistol}
    rows = [e("A", "full")] * 6 + [e("A", "save")] * 2 + [e("A", "save", won_last=1), e("A", "save", after_pistol=1), e("B", "save")]
    assert money_point(rows, "A") == {"type": "money", "n": 6, "of": 8, "others": {"n": 0, "of": 1}}
    assert money_point(rows, "B") is None


def test_unknown_team(tmp_path):
    radar = make(tmp_path)
    assert brief(radar.store, radar.examples, {"team": "Z", "map": "haven"}) is None


def test_rare_spots_are_left_out(tmp_path):
    radar = make(tmp_path, matches=7)  # each place is used in only 1 match of 7
    assert "spot" not in {p["type"] for p in brief(radar.store, radar.examples, {"team": "A", "map": "haven"})["points"]}
