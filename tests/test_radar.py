"""Tests for the Buy Radar screen. All data here is invented."""
import csv
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.radar import Radar  # noqa: E402
from app.utility import Store  # noqa: E402
from core.parse_match import ABILITY_COLS, KILL_COLS, LOADOUT_COLS, ROUND_COLS, buy_type  # noqa: E402


def make(folder, matches=7, flip_last=False):
    rng, out = random.Random(3), {"rounds": [], "kills": [], "abilities": [], "loadouts": []}
    for m in range(matches):
        for n in range(1, 13):
            for team in "AB":
                b = {"series_id": str(m), "session": "1", "game_id": f"g{m}", "map": "haven", "round": n, "patch": "p", "team_id": team}
                money = rng.choice([6000, 14000, 26000])
                loadout = {6000: 3000, 14000: 15000, 26000: 24000}[money]
                if flip_last and m == matches - 1:
                    loadout = 27000 - loadout
                out["rounds"].append(b | {
                    "team": team, "side": "defender" if team == "A" else "attacker", "started_at": f"2025-01-{m + 1:02}T00:{n:02}:00Z",
                    "money_start": money, "loadout_start": 0, "loadout_value": loadout, "buy_type": buy_type(n, loadout), "won": int(team == "A")})
                out["loadouts"].append(b | {"player_id": team, "player": team, "agent": "Cypher", "weapons": "operator"})
                out["abilities"].append(b | {"player_id": team, "player": team, "agent": "Cypher", "ability": "trapwire", "x": m * 5000, "y": 0,
                                             "side": "defender", "seconds_into_round": ""})
    folder.mkdir(parents=True, exist_ok=True)
    for (name, rows), cols in zip(out.items(), (ROUND_COLS, KILL_COLS, ABILITY_COLS, LOADOUT_COLS)):
        with open(folder / f"{name}.csv", "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, cols)
            w.writeheader()
            w.writerows(rows or [dict.fromkeys(cols, "")])
    return Radar(Store(folder))


def test_games_need_history_and_come_newest_first(tmp_path):
    assert [g["id"] for g in make(tmp_path).games()["games"]] == ["6|1|g6", "5|1|g5", "4|1|g4"]
    assert make(tmp_path / "few", matches=4).games()["games"] == []


def test_forecast_reads_money_and_explains_itself(tmp_path):
    r = make(tmp_path).forecast({"game": "6|1|g6", "team": "A"})
    assert r["learned_from"] == 6 and r["rounds"][0]["forecast"] is None  # pistol
    guessed = [x for x in r["rounds"] if x["forecast"]]
    assert sum(x["forecast"]["pick"] == x["buy"] for x in guessed) >= len(guessed) - 1
    assert any("credits" in w for x in guessed for w in x["forecast"]["why"])
    assert r["rounds"][3]["score"] == [3, 0]


def test_forecast_never_sees_the_match_itself(tmp_path):
    ask = {"game": "6|1|g6", "team": "A"}
    a = make(tmp_path / "a").forecast(ask)["rounds"][1]["forecast"]["chances"]
    b = make(tmp_path / "b", flip_last=True).forecast(ask)["rounds"][1]["forecast"]["chances"]
    assert a == b


def test_viewer_mode_hides_money(tmp_path):
    r = make(tmp_path).forecast({"game": "6|1|g6", "team": "A", "view": "match"})
    assert not any("credits between" in w or "gear" in w for x in r["rounds"] if x["forecast"] for w in x["forecast"]["why"])


def test_expect_uses_only_earlier_matches(tmp_path):
    e = make(tmp_path).expect({"game": "4|1|g4", "team": "A", "round": "2", "buy": "full"})
    assert e["same_buy"] and max(c[0] for c in e["casts"]) == 3 * 5000
    assert e["operator"]["held"] == e["operator"]["of"] == e["rounds"]


def test_unknown_match(tmp_path):
    r = make(tmp_path)
    assert r.forecast({"game": "x", "team": "A"}) is None and r.expect({}) is None
