"""BlindLoad parser: turns GRID match feeds into simple tables.

    rounds.csv     one row per team per round (money, loadout, buy type, result)
    kills.csv      one row per kill (weapon, both positions, sides)
    abilities.csv  one row per ability cast (position and aim direction)
    loadouts.csv   one row per player per round (weapons, armour and abilities when buying ends,
                   and the abilities still unused at the player's death or the end of the round)
    hits.csv       one row per hit on an enemy (weapon or ability, body part, damage, health left)
    map_floor.csv  how often players were seen in each square metre of each map
    tracks.csv     every known position of every player in each round, with the time
    places.csv     where each side starts, and where the spike is planted

Usage:
    python core/parse_match.py --series 2748743
    python core/parse_match.py --series 2748743 2748744
    python core/parse_match.py --find "Cloud9" --limit 5
    python core/parse_match.py --again        (reads the matches you already have once more)

Output goes to data/processed/, which is git-ignored. NEVER commit it: the
tables contain licensed match data. Each run replaces the previous tables.
"""
import argparse
import csv
import json
from collections import Counter
from datetime import datetime
from pathlib import Path

try:
    from core.probe import default_data_dir, open_feed
except ImportError:  # run as a script: python core/parse_match.py
    from probe import default_data_dir, open_feed

PROJECT = Path(__file__).resolve().parent.parent

ROUND_COLS = [
    "series_id", "session", "game_id", "map", "round", "team_id", "team", "side",
    "started_at", "money_start", "loadout_start", "money_after_buy", "loadout_value",
    "buy_type", "won", "win_type", "patch", "event",
]
KILL_COLS = [
    "series_id", "session", "game_id", "map", "round", "occurred_at", "seconds_into_round",
    "weapon", "weapon_from",
    "killer_id", "killer", "killer_team_id", "killer_side", "killer_x", "killer_y", "killer_loadout",
    "victim_id", "victim", "victim_team_id", "victim_side", "victim_x", "victim_y",
    "killer_agent", "victim_agent", "patch",
]
ABILITY_COLS = [
    "series_id", "session", "game_id", "map", "round", "occurred_at", "seconds_into_round",
    "player_id", "player", "team_id", "side", "ability", "x", "y", "z",
    "aim_x", "aim_y", "aim_z", "position_from", "quality", "agent", "patch",
]
LOADOUT_COLS = [
    "series_id", "session", "game_id", "map", "round", "player_id", "player",
    "team_id", "side", "agent", "weapons", "loadout_value", "armor", "abilities", "left", "patch",
]
HIT_COLS = ["series_id", "session", "game_id", "round", "seconds", "attacker_id", "ax", "ay", "victim_id", "vx", "vy",
            "source", "part", "damage", "health"]
# Every gun. Anything else a player carries is counted and listed at the end of
# a run, so a new or renamed gun cannot go missing without us noticing.
WEAPONS = {
    "classic", "shorty", "frenzy", "ghost", "bandit", "sheriff", "stinger", "spectre",
    "bucky", "judge", "bulldog", "guardian", "phantom", "vandal", "marshal", "outlaw",
    "operator", "ares", "odin",
}


def buy_type(round_no, loadout):
    """Label a team's buy from its total loadout value after the buy phase.

    Common community cut-offs, not official ones. Adjust with a coach's input.
    """
    if round_no in (1, 13):
        return "pistol"
    if loadout is None:
        return ""
    if loadout < 5000:
        return "eco"
    if loadout < 10000:
        return "light"
    if loadout < 20000:
        return "half"
    return "full"


def seconds_between(start, end):
    if not start or not end:
        return ""
    def parse(t):
        return datetime.fromisoformat(t.replace("Z", "+00:00"))
    return round((parse(end) - parse(start)).total_seconds(), 2)


def dig(obj, *keys):
    for k in keys:
        obj = obj.get(k) if isinstance(obj, dict) else None
    return obj


def load_supplement(path):
    """Ability casts keyed by the id of the matching GRID event."""
    if not path.exists():
        return {}
    casts = {}
    with open_feed(path) as f:
        for line in f:
            if line.strip():
                c = json.loads(line)
                if c.get("grid_event_id"):
                    casts[c["grid_event_id"]] = c
    return casts


class Metadata:
    """Agents and patches from the dataset's meta/ folder. Works without it."""

    def __init__(self, root=None):
        self.agents, self.patches, self.events = {}, {}, {}
        self.found = False
        folder = Path(root) / "meta" if root else None
        if folder and (folder / "rosters.csv").exists() and (folder / "games.csv").exists():
            self.found = True
            for r in self._valorant_rows(folder / "rosters.csv"):
                self.agents[(r["series_id"], r["game_id"], r["player_id"])] = r["character_name"]
            for r in self._valorant_rows(folder / "games.csv"):
                self.patches[(r["series_id"], r["game_id"])] = r["patch"]
        series = Path(root) / "val" / "series.csv" if root else None
        if series and series.exists():
            with open(series, newline="", encoding="utf-8-sig") as f:
                self.events = {r["series_id"]: r["event"] for r in csv.DictReader(f)}

    @staticmethod
    def _valorant_rows(path):
        # The files also cover League of Legends, and ids can repeat between games
        with open(path, newline="", encoding="utf-8-sig") as f:
            return [r for r in csv.DictReader(f) if r["title"] == "val"]


class SeriesParser:
    def __init__(self, series_id, casts=None, meta=None):
        self.series_id = series_id
        self.casts = casts or {}
        self.meta = meta or Metadata()
        self.loadouts = {}
        self.other_items = Counter()
        self.hits = []  # one tuple per hit, in the order of HIT_COLS without the series
        self.tracks, self.moments = {}, []  # positions by (session, game, round, player); plants and defuses
        self.places = []  # (session, game, kind, x, y)
        self.floor = Counter()  # (session, game, x, y) in whole metres -> times seen
        self.stashed_weapons = self.no_inventory = 0
        self.session = 0
        self.rounds, self.kills, self.abilities = {}, [], []
        self.rolled_back = 0
        self.final = {}  # session -> last full state
        self.reset()

    def reset(self):
        self.session += 1
        self.game_id = None
        self.round_no = None
        self.live_since = None
        self.maps, self.team_names = {}, {}
        self.charges = {}  # (player, ability) -> uses left, as last seen in the feed
        self.damage = {}  # (game, round, attacker, victim) -> last damage source

    # ---- helpers
    def base(self, at):
        return {
            "series_id": self.series_id, "session": self.session, "game_id": self.game_id,
            "map": self.maps.get(self.game_id, ""), "round": self.round_no, "occurred_at": at,
            "seconds_into_round": seconds_between(self.live_since, at),
        }

    def round_row(self, team_id):
        key = (self.session, self.game_id, self.round_no, team_id)
        return self.rounds.setdefault(key, dict.fromkeys(ROUND_COLS, "") | {
            "series_id": self.series_id, "session": self.session, "game_id": self.game_id,
            "round": self.round_no, "team_id": team_id})

    def locate(self, ev):
        """Update the current game and round from what this event touched."""
        games = dig(ev, "seriesStateDelta", "games") or []
        if games and games[-1].get("id"):
            if games[-1]["id"] != self.game_id:
                self.game_id, self.round_no, self.live_since = games[-1]["id"], None, None
            numbers = [s["sequenceNumber"] for s in games[-1].get("segments") or []
                       if s.get("sequenceNumber") is not None and s.get("type", "round") == "round"]
            if numbers and max(numbers) != self.round_no:
                self.round_no, self.live_since = max(numbers), None

    def read_state(self, state):
        for team in state.get("teams") or []:
            if team.get("name"):
                self.team_names[team["id"]] = team["name"]
        for game in state.get("games") or []:
            if dig(game, "map", "name"):
                self.maps[game["id"]] = game["map"]["name"]

    def economy(self, at, state, after_buy):
        if self.round_no is None:
            return
        for game in state.get("games") or []:
            if game["id"] != self.game_id:
                continue
            for team in game.get("teams") or []:
                row = self.round_row(team["id"])
                row["side"] = team.get("side") or row["side"]
                if after_buy:
                    row["money_after_buy"] = team.get("money", "")
                    row["loadout_value"] = team.get("loadoutValue", "")
                else:
                    row["started_at"] = at
                    row["money_start"] = team.get("money", "")
                    row["loadout_start"] = team.get("loadoutValue", "")  # kept from last round

    # ---- events
    def handle(self, env, ev):
        kind, at = ev.get("type", ""), env.get("occurredAt")
        if kind == "grid-started-feed":
            if self.final.get(self.session):  # a second recording in the same file
                self.reset()
            return
        if kind == "series-!started-game":
            self.drop_game(dig(ev, "target", "id"))
            return
        self.locate(ev)
        state = ev.get("seriesState") or {}
        self.add_floor(ev, state)
        self.add_charges(ev, state)
        self.add_tracks(at, ev, state)
        if ev.get("includesFullState") and state:
            self.read_state(state)
            self.final[self.session] = state

        if kind == "round-started-freezetime":
            self.economy(at, state, after_buy=False)
            self.add_starts(state)
        elif kind == "round-ended-freezetime":
            self.live_since = at
            self.economy(at, state, after_buy=True)
            self.add_loadouts(state)
        elif kind == "team-won-round" and self.round_no is not None:
            winner = ev["actor"]["id"]
            self.keep_left()
            for key, row in self.rounds.items():
                if key[:3] == (self.session, self.game_id, self.round_no):
                    row["won"] = 1 if key[3] == winner else 0
                    row["win_type"] = dig(ev, "actor", "state", "round", "winType") or ""
        elif kind == "player-damaged-player":
            sources = dig(ev, "actor", "stateDelta", "round", "damageDealtSources") or []
            name = dig(sources[-1], "source", "name") if sources else None
            self.add_hit(at, ev, name)
            if name:
                self.damage[(self.game_id, self.round_no, ev["actor"]["id"], ev["target"]["id"])] = name
        elif kind == "player-killed-player":
            self.add_kill(at, ev)
            self.keep_left(ev["target"].get("id"))
        elif kind == "player-used-ability":
            self.add_ability(at, ev)
        elif kind == "player-completed-defuseBomb":
            self.add_moment("defuse", at, ev)
        elif kind == "player-completed-explodeBomb":
            self.add_moment("explode", at, ev)
        elif kind == "player-completed-plantBomb":
            self.add_moment("plant", at, ev)
            self.add_place("spike", self.game_id, dig(ev, "actor", "state", "game", "position"))

    def add_charges(self, ev, state):
        """Remembers how many uses of each ability everybody has left."""
        people = [(who.get("id"), dig(who, "state", "game", "abilities")) for who in (ev.get("actor") or {}, ev.get("target") or {})]
        if ev.get("includesFullState") and ev.get("type") not in ("game-ended-round", "team-won-round"):  # by then they are being refilled
            whole = [(p["id"], p.get("abilities")) for g in state.get("games") or [] if g["id"] == self.game_id
                     for team in g.get("teams") or [] for p in team.get("players") or [] if p.get("abilities") is not None]
            known = {pid for pid, _ in whole}  # a complete list: forget the abilities of the agent played on the map before
            self.charges = {k: n for k, n in self.charges.items() if k[0] not in known}
            people += whole
        for pid, abilities in people:
            for a in abilities or []:
                if isinstance(a.get("charges"), int):
                    self.charges[(pid, a.get("name") or a["id"])] = a["charges"]

    def uses(self, pid):
        return ";".join(f"{name}:{n}" for (who, name), n in self.charges.items() if who == pid and n > 0)

    def keep_left(self, pid=None):
        """What a player never used: written down at the death, or at the end of the round for who is still alive."""
        for key, row in self.loadouts.items():
            if key[:3] == (self.session, self.game_id, self.round_no) and row["left"] is None and pid in (None, key[3]):
                row["left"] = self.uses(key[3])

    def add_hit(self, at, ev, source):
        t = seconds_between(self.live_since, at)
        if t == "" or self.round_no is None:
            return
        a, v = (dig(ev, who, "state", "game", "position") or {} for who in ("actor", "target"))
        dealt = dig(ev, "actor", "stateDelta", "round") or {}
        parts = dealt.get("damageDealtTargets") or [{}]
        health = dig(ev, "target", "state", "round", "currentHealth")
        whole = lambda n: round(n) if isinstance(n, (int, float)) else ""
        self.hits.append((self.session, self.game_id, self.round_no, t, ev["actor"].get("id"), whole(a.get("x")), whole(a.get("y")),
                          ev["target"].get("id"), whole(v.get("x")), whole(v.get("y")), source or "unknown",
                          dig(parts[-1], "target", "name") or "", whole(dealt.get("damageDealt")), max(0, whole(health)) if health is not None else ""))

    def add_floor(self, ev, state):
        spots = [(self.game_id, dig(ev, who, "state", "game", "position")) for who in ("actor", "target")]
        if ev.get("includesFullState"):
            spots += [(game["id"], player.get("position")) for game in state.get("games") or []
                      if game["id"] == self.game_id
                      for team in game.get("teams") or [] for player in team.get("players") or []]
        for game_id, pos in spots:
            x, y = dig(pos, "x"), dig(pos, "y")
            if game_id and isinstance(x, (int, float)) and isinstance(y, (int, float)) and (x or y):
                self.floor[(self.session, game_id, int(x // 100), int(y // 100))] += 1

    def add_moment(self, kind, at, ev):
        t = seconds_between(self.live_since, at)
        if t != "":
            pos = dig(ev, "actor", "state", "game", "position") or {}
            self.moments.append((self.session, self.game_id, self.round_no, t, kind, ev["actor"].get("id", ""), pos.get("x", ""), pos.get("y", "")))

    def add_tracks(self, at, ev, state):
        if self.round_no is None:
            return
        t = seconds_between(self.live_since, at)
        seen = [(who.get("id"), dig(who, "state", "game", "position")) for who in (ev.get("actor") or {}, ev.get("target") or {})
                if who.get("type") == "player"]
        if ev.get("includesFullState"):
            seen += [(player["id"], player.get("position")) for game in state.get("games") or [] if game["id"] == self.game_id
                     for team in game.get("teams") or [] for player in team.get("players") or []]
        for pid, pos in seen:
            x, y = dig(pos, "x"), dig(pos, "y")
            if isinstance(x, (int, float)) and isinstance(y, (int, float)) and (x or y):
                track = self.tracks.setdefault((self.session, self.game_id, self.round_no, pid), [])
                if t == "":
                    track[:] = [(0, round(x), round(y))]  # only the last place before the round goes live
                else:
                    track.append((t, round(x), round(y)))

    def add_place(self, kind, game_id, pos):
        x, y = dig(pos, "x"), dig(pos, "y")
        if game_id and isinstance(x, (int, float)) and isinstance(y, (int, float)) and (x or y):
            self.places.append((self.session, game_id, kind, round(x), round(y)))

    def add_starts(self, state):
        for game in state.get("games") or []:
            if game["id"] == self.game_id:
                for team in game.get("teams") or []:
                    for player in team.get("players") or []:
                        self.add_place(team.get("side", ""), game["id"], player.get("position"))

    def add_loadouts(self, state):
        if self.round_no is None:
            return
        for game in state.get("games") or []:
            if game["id"] != self.game_id:
                continue
            for team in game.get("teams") or []:
                for player in team.get("players") or []:
                    items = dig(player, "inventory", "items")
                    if items is None:
                        self.no_inventory += 1
                    weapons = []
                    for item in items or []:
                        name = str(item.get("name") or item.get("id") or "unnamed").lower()
                        if name in WEAPONS:
                            weapons.append(name)
                            self.stashed_weapons += item.get("stashed") is True
                        else:
                            self.other_items[name] += 1
                    key = (self.session, self.game_id, self.round_no, player["id"])
                    self.loadouts[key] = {
                        "series_id": self.series_id, "session": self.session, "game_id": self.game_id,
                        "round": self.round_no, "player_id": player["id"], "player": player.get("name", ""),
                        "team_id": team["id"], "side": team.get("side", ""),
                        "weapons": ";".join(sorted(weapons)), "loadout_value": player.get("loadoutValue", ""),
                        "armor": player.get("currentArmor", ""), "abilities": self.uses(player["id"]), "left": None,
                    }

    def add_kill(self, at, ev):
        row = self.base(at)
        for role, who in (("killer", ev["actor"]), ("victim", ev["target"])):
            st = who.get("state") or {}
            row |= {
                f"{role}_id": who.get("id"), role: st.get("name", ""),
                f"{role}_team_id": st.get("teamId", ""), f"{role}_side": st.get("side", ""),
                f"{role}_x": dig(st, "game", "position", "x"),
                f"{role}_y": dig(st, "game", "position", "y"),
            }
        row["killer_loadout"] = dig(ev, "actor", "state", "game", "loadoutValue")
        weapons = list(dig(ev, "actor", "stateDelta", "round", "weaponKills") or {})
        row["weapon"], row["weapon_from"] = (weapons[0], "kill") if len(weapons) == 1 else ("", "")
        row["_damage"] = self.damage  # looked up at the end: damage can arrive after the kill
        self.kills.append(row)

    def add_ability(self, at, ev):
        st = dig(ev, "actor", "state") or {}
        cast = self.casts.get(ev.get("id"))
        exact = dig(cast, "interpolated", "position")
        pos = exact or dig(st, "game", "position") or {}
        aim = dig(cast, "interpolated", "view") or {}
        self.abilities.append(self.base(at) | {
            "player_id": ev["actor"].get("id"), "player": st.get("name", ""),
            "team_id": st.get("teamId", ""), "side": st.get("side", ""),
            "ability": dig(cast, "ability") or dig(ev, "target", "state", "name") or dig(ev, "target", "id"),
            "x": pos.get("x"), "y": pos.get("y"), "z": pos.get("z"),
            "aim_x": aim.get("x"), "aim_y": aim.get("y"), "aim_z": aim.get("z"),
            "position_from": "supplement" if exact else "feed", "quality": dig(cast, "quality") or "",
        })

    def drop_game(self, game_id):
        """An abandoned map was rolled back: forget everything from it."""
        def keep(row):
            return not (row["session"] == self.session and row["game_id"] == game_id)
        self.rounds = {k: r for k, r in self.rounds.items() if keep(r)}
        self.kills = [r for r in self.kills if keep(r)]
        self.abilities = [r for r in self.abilities if keep(r)]
        self.loadouts = {k: r for k, r in self.loadouts.items() if keep(r)}
        self.tracks = {k: v for k, v in self.tracks.items() if k[:2] != (self.session, game_id)}
        self.hits = [h for h in self.hits if h[:2] != (self.session, game_id)]
        self.moments = [m for m in self.moments if m[:2] != (self.session, game_id)]
        self.places = [p for p in self.places if p[:2] != (self.session, game_id)]
        self.floor = Counter({k: n for k, n in self.floor.items() if k[:2] != (self.session, game_id)})
        self.rolled_back += 1
        if self.game_id == game_id:
            self.game_id = self.round_no = self.live_since = None

    def finish(self):
        for row in self.rounds.values():
            row["map"] = self.maps.get(row["game_id"], "")
            row["team"] = self.team_names.get(row["team_id"], "")
            value = row["loadout_value"]
            row["event"] = self.meta.events.get(self.series_id, "")
            row["buy_type"] = buy_type(row["round"], None if value == "" else value)
        for row in self.kills:
            damage = row.pop("_damage")
            if not row["weapon"]:
                src = damage.get((row["game_id"], row["round"], row["killer_id"], row["victim_id"]))
                row["weapon"], row["weapon_from"] = (src, "last_damage") if src else ("unknown", "")
            row["killer_agent"] = self.agent(row, "killer_id")
            row["victim_agent"] = self.agent(row, "victim_id")
        for row in self.abilities:
            row["agent"] = self.agent(row, "player_id")
        for row in self.loadouts.values():
            row["map"] = self.maps.get(row["game_id"], "")
            row["agent"] = self.agent(row, "player_id")
        for rows in self.tables().values():
            for row in rows:
                row["patch"] = self.meta.patches.get((self.series_id, row["game_id"]), "")
        return self

    def agent(self, row, id_column):
        return self.meta.agents.get((self.series_id, row["game_id"], row[id_column]), "")

    def tables(self):
        return {"rounds": list(self.rounds.values()), "kills": self.kills,
                "abilities": self.abilities, "loadouts": list(self.loadouts.values())}

    def warnings(self):
        """Compare our tables with the final score GRID recorded."""
        out = []
        for session, state in self.final.items():
            if state.get("valid") is False:
                out.append(f"session {session}: GRID marked this series invalid")
            known = {g["id"] for g in state.get("games") or []}
            extra = {r["game_id"] for r in self.rounds.values() if r["session"] == session} - known
            if extra:
                out.append(f"{len(extra)} map(s) in our table are not in GRID's final result")
            for game in state.get("games") or []:
                ours = Counter(r["team_id"] for r in self.rounds.values()
                               if (r["session"], r["game_id"]) == (session, game["id"]) and r["won"] == 1)
                for team in game.get("teams") or []:
                    if ours[team["id"]] != team.get("score", 0):
                        out.append(f"{dig(game, 'map', 'name')}: {self.team_names.get(team['id'])} "
                                   f"won {ours[team['id']]} rounds in our table, GRID says {team.get('score')}")
        for name, rows in self.tables().items():
            n = sum(1 for r in rows if r["round"] is None or not r["game_id"])
            if n:
                out.append(f"{n} {name} rows have no round or game")
        n = sum(1 for r in self.rounds.values() if r["loadout_value"] == "" or r["money_start"] == "")
        if n:
            out.append(f"{n} round rows are missing money or loadout")
        return out


def parse_series(root, series_id, meta=None):
    casts = load_supplement(root / "val-ability-supplements" / f"{series_id}.jsonl.zst")
    parser = SeriesParser(series_id, casts, meta)
    with open_feed(root / "val" / f"events_{series_id}_grid.jsonl.zst") as f:
        for line in f:
            if line.strip():
                env = json.loads(line)
                for ev in env.get("events", []):
                    parser.handle(env, ev)
    return parser.finish()


def find_series(root, text, limit):
    with open(root / "val" / "series.csv", newline="", encoding="utf-8") as f:
        hits = [r["series_id"] for r in csv.DictReader(f)
                if text.lower() in f"{r['event']} {r['stage']} {r['teams']}".lower()]
    print(f"{len(hits)} matches contain '{text}', using {min(limit, len(hits))}")
    return hits[-limit:]  # the newest ones


def main():
    ap = argparse.ArgumentParser(description="BlindLoad match parser")
    ap.add_argument("--series", nargs="+", default=[], help="one or more GRID series ids")
    ap.add_argument("--find", nargs="+", default=[], metavar="TEXT",
                    help="pick matches whose event, stage or teams contain this text; several texts are allowed")
    ap.add_argument("--limit", type=int, default=5, help="most matches to take for each --find text")
    ap.add_argument("--data-dir", default=default_data_dir())
    ap.add_argument("--out", default=str(PROJECT / "data" / "processed"))
    ap.add_argument("--again", action="store_true", help="read the matches in the current tables once more, after an update of BlindLoad")
    args = ap.parse_args()

    root = Path(args.data_dir)
    if not (root / "val").exists():
        raise SystemExit(f"No match data found in {root}. See 'Get the hackathon data' in README.md.")
    ids = args.series + [sid for text in args.find for sid in find_series(root, text, args.limit)]
    if args.again:
        have = Path(args.out) / "rounds.csv"
        if not have.exists():
            raise SystemExit("There are no tables yet. Choose matches with --find TEXT first.")
        with open(have, newline="", encoding="utf-8") as f:
            ids += [r["series_id"] for r in csv.DictReader(f)]
    if not ids:
        raise SystemExit("Choose matches with --series ID or --find TEXT")

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    floor, places, tracks, moments, hits = Counter(), [], [], [], []
    totals, sources, buys, other_items, blanks = Counter(), Counter(), Counter(), Counter(), Counter()
    meta = Metadata(root)
    if not meta.found:
        print("CHECK: meta/ files not found, so agents and patches will be blank")
    tables = (("rounds", ROUND_COLS), ("kills", KILL_COLS), ("abilities", ABILITY_COLS), ("loadouts", LOADOUT_COLS))
    files = {name: open(out / f"{name}.csv", "w", newline="", encoding="utf-8") for name, _ in tables}
    try:
        writers = {name: csv.DictWriter(files[name], cols) for name, cols in tables}
        for w in writers.values():
            w.writeheader()
        ids = list(dict.fromkeys(ids))
        for number, sid in enumerate(ids, 1):
            if not (root / "val" / f"events_{sid}_grid.jsonl.zst").exists():
                print(f"{sid}: no such match file, skipped")
                continue
            p = parse_series(root, sid, meta)
            for name, rows in p.tables().items():
                writers[name].writerows(rows)
                totals[name] += len(rows)
                for row in rows:
                    blanks[f"{name} rows without a patch"] += not row["patch"]
                    for col in ("agent", "killer_agent", "victim_agent"):
                        if col in row:
                            blanks[f"{name} rows without {col}"] += not row[col]
            blanks["loadouts rows without a gun"] += sum(not r["weapons"] for r in p.loadouts.values())
            blanks["player snapshots without an inventory"] += p.no_inventory
            blanks["guns marked as stashed"] += p.stashed_weapons
            other_items.update(p.other_items)
            tracks += [(sid, *key, ";".join(f"{t},{x},{y}" for t, x, y in track)) for key, track in p.tracks.items()]
            moments += [(sid, *m) for m in p.moments]
            hits += [(sid, *h) for h in p.hits]
            places += [(p.maps.get(g, ""), kind, x, y) for _, g, kind, x, y in p.places]
            for (_, game_id, x, y), n in p.floor.items():
                floor[(p.maps.get(game_id, ""), x, y)] += n
            sources.update(r["weapon_from"] or "unknown" for r in p.kills)
            buys.update(r["buy_type"] or "missing" for r in p.rounds.values())
            print(f"[{number}/{len(ids)}] {sid}: {len(p.rounds)} team-rounds, {len(p.kills)} kills, {len(p.abilities)} abilities, "
                  f"{len(p.loadouts)} loadouts"
                  + (f", {p.rolled_back} abandoned map(s) removed" if p.rolled_back else ""))
            problems = p.warnings()
            for w in problems:
                print(f"   CHECK: {w}")
            if not problems:
                print("   OK: round wins match GRID's final score")
    finally:
        for f in files.values():
            f.close()

    with open(out / "map_floor.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["map", "x", "y", "count"])
        w.writerows([*key, n] for key, n in sorted(floor.items()))
    with open(out / "tracks.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["series_id", "session", "game_id", "round", "player_id", "track"])
        w.writerows(tracks)
    with open(out / "hits.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(HIT_COLS)
        w.writerows(hits)
    with open(out / "moments.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["series_id", "session", "game_id", "round", "seconds", "kind", "player_id", "x", "y"])
        w.writerows(moments)
    with open(out / "places.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["map", "kind", "x", "y"])
        w.writerows(places)
    print(f"\nSaved to {out}")
    print("Map squares seen:", dict(Counter(name for name, _, _ in floor)))
    print("Rows:", dict(totals) | {"hits": len(hits)})
    print("Weapon found from:", dict(sources))
    print("Buy types:", dict(buys))
    print("Items that are not guns:", dict(other_items.most_common(30)) or "none")
    for label, n in blanks.items():
        if n and (meta.found or not label.endswith(("patch", "agent"))):
            print(f"CHECK: {n} {label}")


if __name__ == "__main__":
    main()
