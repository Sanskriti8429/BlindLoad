"""Tests for Buy Radar. All data here is invented."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from core.buy_radar import BuyModel, build_examples, split  # noqa: E402


def game(series, buys, wins, day, team="A"):
    return [{"series_id": series, "session": "1", "game_id": "g" + series, "team_id": team, "team": team,
             "round": str(i + 1), "side": "attacker", "buy_type": b, "won": str(w), "map": "m",
             "started_at": f"2025-01-{day:02}T00:{i:02}:00Z", "money_start": "9000", "loadout_start": "1000"}
            for i, (b, w) in enumerate(zip(buys, wins))]


def test_features_use_only_the_past():
    ex = build_examples(game("1", ["pistol", "eco", "full", "half"], [0, 0, 1, 0], 1))
    assert [e["label"] for e in ex] == ["save", "full", "half"]
    assert [e["loss_streak"] for e in ex] == [1, 2, 0]
    assert [e["score_diff"] for e in ex] == [-1, -2, -1]
    assert [e["won_last"] for e in ex] == [0, 0, 1]
    assert [e["after_pistol"] for e in ex] == [1, 0, 0]
    assert [e["prev_save"] for e in ex] == [0, 1, 0]


def test_result_of_the_round_itself_is_not_used():
    names = ("won_last", "loss_streak", "score_diff", "fights_after_loss")
    a = build_examples(game("1", ["pistol", "eco"], [0, 0], 1))[-1]
    b = build_examples(game("1", ["pistol", "eco"], [0, 1], 1))[-1]
    assert [a[n] for n in names] == [b[n] for n in names]


def test_habit_comes_from_earlier_matches_only():
    buys = ["pistol", "full", "full", "full"]
    ex = build_examples(game("2", buys, [0] * 4, 2) + game("1", buys, [0] * 4, 1))
    first = {e["fights_after_loss"] for e in ex if e["row"]["series_id"] == "1"}
    second = {e["fights_after_loss"] for e in ex if e["row"]["series_id"] == "2"}
    assert first == {0.5} and min(second) > 0.5


def test_split_keeps_newest_matches_for_testing():
    rows = [r for d in range(1, 9) for r in game(str(9 - d), ["pistol", "eco"], [0, 0], d)]
    train, test = split(build_examples(rows))
    assert {e["row"]["series_id"] for e in test} == {"1", "2"}
    assert not {e["row"]["series_id"] for e in train} & {"1", "2"}


def test_model_learns_an_obvious_pattern():
    x = [[m] for m in range(30)]
    labels = ["save" if m < 10 else "half" if m < 20 else "full" for m in range(30)]
    poor, middle, rich = BuyModel().fit(x, labels).predict([[1], [15], [28]])
    assert poor[2] > 0.8 and middle[1] == max(middle) and rich[0] > 0.8  # LABELS order: full, half, save
    assert all(abs(sum(p) - 1) < 1e-9 for p in (poor, middle, rich))
