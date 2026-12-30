"""Tests for the Utility Map. All data here is invented."""
import csv
import json
import sys
import threading
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.server import make_handler  # noqa: E402
from app.utility import MissingData, Store, category, ground, landmarks, side_of, tidy, time_of, timeline  # noqa: E402
from core.parse_match import ABILITY_COLS, KILL_COLS, LOADOUT_COLS, ROUND_COLS  # noqa: E402


def make_tables(folder, rounds=10):
    """Team A plays Cypher in every round but the last. He traps one spot in 6 rounds."""
    out = {"rounds": [], "kills": [], "abilities": [], "loadouts": []}
    for n in range(1, rounds + 1):
        base = {"series_id": "1", "session": "1", "game_id": "g", "map": "haven", "round": n, "patch": "10.0"}
        agent = "Cypher" if n < rounds else "Sova"
        out["rounds"].append(base | {"team_id": "A", "team": "Alpha", "side": "defender", "buy_type": "full", "loadout_start": 0})
        out["loadouts"].append(base | {"player": "p1", "team_id": "A", "agent": agent, "weapons": "vandal"})
        if n <= 6:
            for _ in range(2):  # placed twice in the same round
                out["abilities"].append(base | {
                    "player": "p1", "team_id": "A", "side": "defender", "agent": "Cypher", "ability": "trapwire",
                    "x": 1000 + n * 10, "y": 2000, "seconds_into_round": "", "aim_x": 0.6, "aim_y": 0.8, "aim_z": 0})
        if n in (7, 8):
            out["abilities"].append(base | {
                "player": "p1", "team_id": "A", "side": "defender", "agent": "Cypher", "ability": "cyber-cage",
                "x": 9000, "y": 9000, "seconds_into_round": 30, "aim_x": 1, "aim_y": 0, "aim_z": 0})
    folder.mkdir(parents=True, exist_ok=True)
    for (name, rows), cols in zip(out.items(), (ROUND_COLS, KILL_COLS, ABILITY_COLS, LOADOUT_COLS)):
        with open(folder / f"{name}.csv", "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, cols)
            w.writeheader()
            w.writerows(rows or [dict.fromkeys(cols, "")])
    return folder


def test_spot_counts_rounds_not_casts(tmp_path):
    r = Store(make_tables(tmp_path)).query({"map": "haven", "team": "A", "ability": "trapwire"})
    assert len(r["casts"]) == 12 and r["rounds_used"] == 6
    assert len(r["spots"]) == 1
    spot = r["spots"][0]
    assert (spot["rounds"], spot["of"], spot["when"], spot["agent"]) == (6, 9, "setup", "Cypher")
    assert r["base_agent"] == "Cypher" and r["few"]  # 9 rounds with Cypher, not 10


def test_base_does_not_shrink_when_filtering_by_time(tmp_path):
    r = Store(make_tables(tmp_path)).query({"map": "haven", "agent": "Cypher", "time": "mid"})
    assert (len(r["casts"]), r["rounds"], r["spots"]) == (2, 9, [])


def test_filters_and_aim(tmp_path):
    s = Store(make_tables(tmp_path))
    assert s.query({"map": "haven", "side": "attacker"})["rounds"] == 0
    assert s.query({"map": "haven"})["casts"][0][2:4] == [0.6, 0.8]
    assert [c["value"] for c in s.query({"map": "haven"})["choices"]["ability"]] == ["trapwire", "cyber-cage"]


def test_names_and_times():
    assert category("Cyber-Cage") == "Traps and placed utility" and category("FLASH/drive") == "Flashes"
    assert [time_of(t) for t in (None, 0, 20, 40)] == ["setup", "early", "mid", "late"]


def test_missing_tables_are_explained(tmp_path):
    with pytest.raises(MissingData, match="rounds.csv"):
        Store(tmp_path)


def test_server(tmp_path):
    server = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(Store(make_tables(tmp_path))))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}"
    try:
        assert b"BlindLoad" in urllib.request.urlopen(url + "/").read()
        assert json.load(urllib.request.urlopen(url + "/api/utility?map=haven&team=A"))["rounds"] == 10
        first = urllib.request.urlopen(url + "/style.css")  # a file that didn't change isn't sent twice
        with pytest.raises(urllib.error.HTTPError) as e:
            urllib.request.urlopen(urllib.request.Request(url + "/style.css", headers={"If-None-Match": first.headers["ETag"]}))
        assert e.value.code == 304
        for path, host, code in (("/../data/processed/kills.csv", None, 404), ("/", "evil.example", 403)):
            with pytest.raises(urllib.error.HTTPError) as e:
                urllib.request.urlopen(urllib.request.Request(url + path, headers={"Host": host} if host else {}))
            assert e.value.code == code
    finally:
        server.shutdown()
        server.server_close()


def test_unused_utility_is_told_apart_from_no_rounds(tmp_path):
    s = Store(make_tables(tmp_path))
    unused = s.query({"map": "haven", "team": "A", "category": "Smokes"})
    assert (unused["rounds"], unused["played"]) == (0, 10)
    assert s.query({"map": "bind", "team": "A", "category": "Smokes"})["played"] == 0


def test_side_spellings_and_stray_floor():
    assert [side_of(t) for t in ("Attackers", "defender", "defense", "")] == ["attacker", "defender", "defender", ""]
    block = {(x, y) for x in range(3) for y in range(3)}
    assert tidy(block | {(50, 50)}) == block
    thin = {(x, 1) for x in range(3, 30, 2)}  # a rarely used route with gaps
    assert tidy(block | thin) == block | thin


def test_timeline():
    bars = timeline([None, 0, 4.9, 5, 99, 250])
    assert (bars[0], bars[1], bars[2], bars[20], sum(bars)) == (1, 2, 1, 2, 6)


def test_time_bar_keeps_all_times_when_one_is_chosen(tmp_path):
    r = Store(make_tables(tmp_path)).query({"map": "haven", "time": "mid"})
    assert len(r["casts"]) == 2 and sum(r["timeline"]) == 14


def test_ground_follows_cast_heights():
    cells = {(x, y) for x in range(30) for y in range(12)}
    seen = {(x, y): [0, 0, 400] if x < 15 else [300, 310, 900] for x, y in cells if y % 2}
    h = {(x, y): z for x, y, z in ground(cells, seen)}
    assert h[(3, 6)] < 0.2 and 2.8 < h[(27, 6)] < 3.2  # jumps (400, 900) are ignored
    assert {z for _, _, z in ground(cells, {})} == {0}


def test_landmarks_find_starts_and_sites():
    near = [(d, 0) for d in range(-300, 301, 100)]
    rows = [("attacker", 100, 100)] * 9 + [("defender", 9000, 0)] * 9 + [("attacker", 5000, 5000)]
    rows += [("spike", 4000 + x, 3000) for x, _ in near] + [("spike", 4000 + x, -3000) for x, _ in near] + [("spike", 0, 9999)]
    found = landmarks(rows)
    assert [(p["kind"], p["x"]) for p in found[:2]] == [("attacker", 100), ("defender", 9000)]
    assert sorted(p["y"] for p in found[2:]) == [-3000, 3000]


def test_site_letters():
    from app.utility import letter_sites
    down = lambda *xs: [{"kind": "site", "text": "Spike site", "x": x, "y": 0} for x in xs]
    across = lambda *ys: [{"kind": "site", "text": "Spike site", "x": 0, "y": y} for y in ys]
    text = lambda name, sites: [p["text"] for p in letter_sites(name, sites)]
    assert text("haven", down(10, 90, 50)) == ["C site", "A site", "B site"]  # top to bottom
    assert text("ascent", down(10, 90)) == ["B site", "A site"]
    assert text("bind", across(10, 90)) == ["B site", "A site"]  # left to right
    assert text("lotus", across(90, 10, 50)) == ["A site", "C site", "B site"]
    assert text("lotus", across(90, 10)) == ["Spike site"] * 2  # one site is missing, so don't guess
    assert text("a new map", down(10, 90)) == ["Spike site"] * 2


def test_broken_map_file_falls_back_to_a_simple_map(tmp_path):
    from app.shapes import Shapes
    (tmp_path / "maps").mkdir()
    (tmp_path / "maps" / "haven.npz").write_bytes(b"stopped halfway")
    shape = Shapes(tmp_path, {"haven": [(0, 0, 0), (1, 0, 0)]}).get("haven")
    assert shape[5] is None and (shape[2] == 1).sum() == 50  # two squares of a metre, each 5 by 5
