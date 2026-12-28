"""Tests for the buy advice. All data here is invented."""
import sys
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.advice import PRICES, Advisor  # noqa: E402
from core.parse_match import WEAPONS  # noqa: E402


def example(team, label, won_last, prev, after_pistol=0, overtime=0):
    return {"row": {"team_id": team}, "label": label, "won_last": won_last, "after_pistol": after_pistol, "overtime": overtime,
            **{f"prev_{k}": int(k == prev) for k in ("save", "half", "full")}}


def advisor(examples, half_wins):
    """half_wins: how often a half buy beats each kind of buy, out of 100 rounds."""
    rounds = {}
    for theirs, wins in half_wins.items():
        for i in range(100):
            buy = {"save": "eco"}.get(theirs, theirs)
            guns = {"p": ("p", "Jett", ["vandal" if buy == "full" else "ghost"])}
            rounds[(theirs, "1", "g", str(i), "A")] = {"buy": "half", "won": i < wins, "guns": {"p": ("p", "Jett", ["spectre", "ghost"])}}
            rounds[(theirs, "1", "g", str(i), "B")] = {"buy": buy, "won": i >= wins, "guns": guns}
    return Advisor(SimpleNamespace(rounds=rounds), examples)


HISTORY = [example("X", "save", 0, "full")] * 20 + [example("X", "full", 1, "full")] * 20 + [example("Y", "full", 0, "full")] * 20
ODDS = {"save": 70, "full": 25}
ASK = {"team": "X", "round": "5", "last": "won", "their_last": "full"}


def test_uses_what_this_team_did_in_the_same_situation():
    a = advisor(HISTORY, ODDS)
    x, y = a.advise(ASK | {"credits": "2500"})["they"], a.advise(ASK | {"credits": "2500", "team": "Y"})["they"]
    assert (x["pick"], x["team"]) == ("save", {"n": {"save": 20}, "of": 20})
    assert y["pick"] == "full"
    assert a.advise(ASK | {"credits": "2500", "last": "lost"})["they"]["pick"] == "full"  # now X won last round


def test_half_buy_against_a_save_but_save_against_a_full_buy():
    a = advisor(HISTORY, ODDS)
    assert a.advise(ASK | {"credits": "2500"})["buy"] == "half"
    assert a.advise(ASK | {"credits": "2500", "team": "Y"})["buy"] == "save"


def test_never_spends_more_than_the_player_has():
    a = advisor(HISTORY, ODDS)
    for team in "XY":
        for credits in range(0, 9001, 50):
            for number in (1, 2, 5, 12, 13, 24, 26):
                for last, streak in (("won", "0"), ("lost", "1"), ("lost", "3")):
                    r = a.advise(ASK | {"team": team, "credits": str(credits), "round": str(number), "last": last, "streak": streak})
                    spent = r["gun"]["price"] + r["shield"]["price"]
                    assert spent + r["abilities"] + r["keep"] == credits, (credits, number, r)
                    assert all(g["price"] <= credits for g in r["or"])


def test_full_buy_and_shields():
    a = advisor(HISTORY, ODDS)
    rich, tight = a.advise(ASK | {"credits": "4500"}), a.advise(ASK | {"credits": "3300"})
    assert (rich["buy"], rich["gun"]["name"], rich["shield"]["name"]) == ("full", "vandal", "heavy")
    assert (tight["buy"], tight["shield"]["name"], tight["abilities"]) == ("full", "light", 0)
    assert "operator" in [g["name"] for g in a.advise(ASK | {"credits": "6000"})["or"]]


def test_save_leaves_enough_for_next_round():
    r = advisor(HISTORY, ODDS).advise(ASK | {"credits": "2500", "team": "Y"})
    assert r["keep"] + 1900 >= 3900


def test_last_round_of_a_half_spends_everything():
    r = advisor(HISTORY, ODDS).advise(ASK | {"credits": "2500", "team": "Y", "round": "12"})
    assert (r["buy"], r["keep"]) == ("half", 0)


def test_bad_input_and_prices():
    a = advisor(HISTORY, ODDS)
    assert a.advise({}) is None and a.advise(ASK | {"credits": "99999"}) is None
    assert WEAPONS <= set(PRICES)
