"""Tests for the parser. All match data here is invented."""
import json
import sys
from pathlib import Path

import pytest

zstandard = pytest.importorskip("zstandard")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from core.parse_match import Metadata, buy_type, parse_series  # noqa: E402


class Feed:
    def __init__(self):
        self.envs, self.n, self.games = [], 0, []

    def add(self, kind, actor=None, target=None, delta=None, full=False):
        self.n += 1
        ev = {"id": f"ev{self.n}", "type": kind, "actor": actor or {}, "target": target or {},
              "seriesStateDelta": delta or {}, "includesFullState": full,
              "seriesState": json.loads(json.dumps(self.state())) if full else {}}
        self.envs.append({"occurredAt": f"2025-01-01T00:{self.n // 60:02}:{self.n % 60:02}.000Z", "events": [ev]})
        return ev["id"]

    def state(self):
        return {"valid": True, "teams": [{"id": "A", "name": "Alpha"}, {"id": "B", "name": "Beta"}], "games": self.games}

    def start(self, gid):
        self.games.append({"id": gid, "map": {"name": "haven"}, "teams": [
            {"id": "A", "side": "attacker", "money": 4000, "loadoutValue": 1000, "score": 0},
            {"id": "B", "side": "defender", "money": 4000, "loadoutValue": 1000, "score": 0}]})
        self.add("series-started-game", target={"id": gid}, delta={"games": [{"id": gid}]}, full=True)

    def round(self, gid, no, loadout, weapon="vandal", damage_after=False):
        d = {"games": [{"id": gid, "segments": [{"id": f"r{no}", "type": "round", "sequenceNumber": no}]}]}
        self.add("game-started-round", delta=d, full=True)
        self.add("round-started-freezetime", delta=d, full=True)
        self.games[-1]["teams"][0].update(loadoutValue=loadout, money=100)
        self.add("round-ended-freezetime", delta=d, full=True)
        p = lambda i, t, s, x: {"id": i, "state": {"name": i, "teamId": t, "side": s, "game": {"position": {"x": x, "y": 2.0}, "loadoutValue": 3900}}}
        cast = self.add("player-used-ability", p("a1", "A", "attacker", 5.0), {"id": "t", "state": {"name": "smoke"}}, {"games": [{"id": gid}]})
        killer = p("a1", "A", "attacker", 10.0)
        killer["stateDelta"] = {"round": {"weaponKills": {weapon: 1} if weapon else {}}}
        hit = p("a1", "A", "attacker", 10.0)
        hit["stateDelta"] = {"round": {"damageDealtSources": [{"source": {"name": "grenade"}}]}}
        acts = [("player-damaged-player", hit), ("player-killed-player", killer)]
        for kind, who in reversed(acts) if damage_after else acts:
            self.add(kind, who, p("b1", "B", "defender", 20.0), d)
        self.games[-1]["teams"][0]["score"] += 1
        self.add("team-won-round", {"id": "A", "state": {"round": {"winType": "opponentEliminated"}}}, delta=d)
        self.add("game-ended-round", delta=d, full=True)
        return cast


def write(path, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    with zstandard.open(path, "wt", encoding="utf-8") as f:
        f.writelines(json.dumps(r) + "\n" for r in rows)


def run(tmp_path, feed, casts=()):
    write(tmp_path / "val" / "events_1_grid.jsonl.zst", feed.envs)
    write(tmp_path / "val-ability-supplements" / "1.jsonl.zst", casts)
    return parse_series(tmp_path, "1")


def test_rounds_kills_and_abilities(tmp_path):
    f = Feed()
    f.start("g1")
    cast = f.round("g1", 1, 3000)
    f.round("g1", 2, 21000, weapon=None, damage_after=True)
    p = run(tmp_path, f, [{"grid_event_id": cast, "ability": "smoke", "quality": "ok", "interpolated": {
        "position": {"x": 7.0, "y": 8.0, "z": 9.0}, "view": {"x": 1.0, "y": 0.0, "z": 0.0}}}])
    a1, a2 = [r for r in p.rounds.values() if r["team"] == "Alpha"]
    assert (a1["buy_type"], a1["won"], a1["money_start"], a1["money_after_buy"]) == ("pistol", 1, 4000, 100)
    assert (a1["loadout_start"], a1["loadout_value"]) == (1000, 3000) and a1["started_at"]
    assert (a2["round"], a2["buy_type"], a2["map"], a2["loadout_value"]) == (2, "full", "haven", 21000)
    assert [(k["weapon"], k["weapon_from"], k["round"]) for k in p.kills] == [("vandal", "kill", 1), ("grenade", "last_damage", 2)]
    assert (p.kills[0]["killer_x"], p.kills[0]["victim_x"], p.kills[0]["seconds_into_round"]) == (10.0, 20.0, 3.0)
    assert [(a["x"], a["position_from"]) for a in p.abilities] == [(7.0, "supplement"), (5.0, "feed")]
    assert p.warnings() == []


def test_abandoned_map_is_removed(tmp_path):
    f = Feed()
    f.start("bad")
    f.round("bad", 1, 3000)
    f.games.clear()
    f.add("series-!started-game", target={"id": "bad"}, full=True)
    f.start("good")
    f.round("good", 1, 3000)
    p = run(tmp_path, f)
    assert p.rolled_back == 1
    assert {r["game_id"] for r in [*p.rounds.values(), *p.kills, *p.abilities]} == {"good"}
    assert p.warnings() == []


def test_second_session_is_kept_apart(tmp_path):
    f = Feed()
    f.add("grid-started-feed")
    f.start("g1")
    f.round("g1", 1, 3000)
    f.games = []
    f.add("grid-started-feed")
    f.start("g2")
    f.round("g2", 1, 3000)
    p = run(tmp_path, f)
    assert {(k["session"], k["game_id"]) for k in p.kills} == {(1, "g1"), (2, "g2")}
    assert p.warnings() == []


def test_mismatch_is_reported(tmp_path):
    f = Feed()
    f.start("g1")
    f.round("g1", 1, 3000)
    f.envs = [e for e in f.envs if e["events"][0]["type"] != "team-won-round"]
    assert any("GRID says 1" in w for w in run(tmp_path, f).warnings())


def test_buy_type():
    assert [buy_type(5, v) for v in (4999, 5000, 10000, 20000)] == ["eco", "light", "half", "full"]
    assert buy_type(13, 4000) == "pistol"


def give(feed, items):
    """Put one invented player with these items in the latest map."""
    feed.games[-1]["teams"][0]["players"] = [
        {"id": "a1", "name": "a1", "loadoutValue": 4700, "inventory": {"items": items}}]


def write_meta(tmp_path, title="val", game="g1"):
    folder = tmp_path / "meta"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "rosters.csv").write_text(
        "title,series_id,game_id,player_id,character_name\n"
        f"{title},1,{game},a1,Jett\n{title},1,{game},b1,Sage\n", encoding="utf-8")
    (folder / "games.csv").write_text(f"title,series_id,game_id,patch\n{title},1,{game},10.0\n", encoding="utf-8")
    return Metadata(tmp_path)


def parse_with(tmp_path, feed, meta=None):
    write(tmp_path / "val" / "events_1_grid.jsonl.zst", feed.envs)
    return parse_series(tmp_path, "1", meta)


def test_loadouts_agents_and_patch(tmp_path):
    f = Feed()
    f.start("g1")
    give(f, [{"name": "operator", "stashed": True}, {"name": "Ghost"}, {"name": "knife"}])
    f.round("g1", 1, 3000)
    f.round("g1", 2, 3000)
    p = parse_with(tmp_path, f, write_meta(tmp_path))
    rows = p.tables()["loadouts"]
    assert [(r["round"], r["weapons"], r["agent"], r["side"], r["map"]) for r in rows] == [
        (1, "ghost;operator", "Jett", "attacker", "haven"), (2, "ghost;operator", "Jett", "attacker", "haven")]
    assert {(x, y) for _, _, x, y in p.floor} == {(0, 0)} and sum(p.floor.values()) == 10
    assert p.places == []  # this invented player has no position
    assert p.other_items == {"knife": 2} and p.stashed_weapons == 2
    assert (p.kills[0]["killer_agent"], p.kills[0]["victim_agent"], p.abilities[0]["agent"]) == ("Jett", "Sage", "Jett")
    assert all(r["patch"] == "10.0" for rows in p.tables().values() for r in rows)


def test_league_of_legends_metadata_is_ignored(tmp_path):
    f = Feed()
    f.start("g1")
    f.round("g1", 1, 3000)
    p = parse_with(tmp_path, f, write_meta(tmp_path, title="lol"))
    assert p.kills[0]["killer_agent"] == "" and p.kills[0]["patch"] == ""


def test_works_without_metadata_or_inventory(tmp_path):
    f = Feed()
    f.start("g1")
    f.games[-1]["teams"][0]["players"] = [{"id": "a1", "name": "a1"}]
    f.round("g1", 1, 3000)
    p = parse_with(tmp_path, f, Metadata(tmp_path))
    assert not p.meta.found and p.no_inventory == 1
    assert p.tables()["loadouts"][0]["weapons"] == ""


def test_abandoned_map_loadouts_are_removed(tmp_path):
    f = Feed()
    f.start("bad")
    give(f, [{"name": "vandal"}])
    f.round("bad", 1, 3000)
    f.games.clear()
    f.add("series-!started-game", target={"id": "bad"}, full=True)
    p = parse_with(tmp_path, f)
    assert p.loadouts == {} and not p.floor and not p.places and not p.tracks and not p.moments


def test_tracks_hold_times_and_only_one_place_before_the_round(tmp_path):
    f = Feed()
    f.start("g1")
    f.round("g1", 1, 3000)
    for env in f.envs:
        for who in ("actor", "target"):
            if env["events"][0][who].get("id") in ("a1", "b1"):
                env["events"][0][who]["type"] = "player"
    p = parse_with(tmp_path, f)
    track = p.tracks[(1, "g1", 1, "a1")]
    assert [x for _, x, _ in track] == [5, 10, 10] and track[0][0] > 0


def test_hits_and_abilities_left(tmp_path):
    f = Feed()
    f.start("g1")
    give(f, [{"name": "vandal"}])
    f.games[-1]["teams"][0]["players"][0] |= {"currentArmor": 50, "abilities": [{"id": "x", "name": "smoke", "charges": 2}, {"id": "y", "name": "flash", "charges": 0}]}
    f.round("g1", 1, 3000)
    hit = next(e["events"][0] for e in f.envs if e["events"][0]["type"] == "player-damaged-player")
    hit["actor"]["stateDelta"]["round"] |= {"damageDealtTargets": [{"target": {"name": "head"}}], "damageDealt": 85}
    hit["target"]["state"]["round"] = {"currentHealth": -10}
    used = next(e["events"][0] for e in f.envs if e["events"][0]["type"] == "player-used-ability")
    used["actor"]["state"]["game"]["abilities"] = [{"id": "x", "name": "smoke", "charges": 1}]
    p = parse_with(tmp_path, f)
    assert p.hits == [(1, "g1", 1, 2.0, "a1", 10, 2, "b1", 20, 2, "grenade", "head", 85, 0)]
    row = p.tables()["loadouts"][0]
    assert (row["armor"], row["abilities"], row["left"]) == (50, "smoke:2", "smoke:1")
