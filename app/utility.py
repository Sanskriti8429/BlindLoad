"""BlindLoad Utility Map: finds where a team keeps using its abilities.

Reads the tables made by core/parse_match.py. The position of a cast is where
the PLAYER STOOD, not where the ability landed. GRID does not record landings.
"""
import csv
import math
import re
from collections import Counter, defaultdict
from itertools import islice
from pathlib import Path

import numpy as np

from app.shapes import Shapes

SPOT_RADIUS = 500  # centimetres: casts within 5 m count as the same spot
FEW_ROUNDS = 20    # below this many rounds, warn that the sample is small

# Coaches care most about placed utility, so it comes first.
CATEGORIES = {
    "Traps and placed utility": (
        "trapwire cybercage spycam alarmbot turret nanoswarm lockdown trademark rendezvous shear "
        "razorvine steelgarden gravnet sonicsensor barriermesh barrierorb sloworb chokehold interceptor"),
    "Recon": (
        "reconbolt owldrone hauntedge haunt prowler seize trailblazer seekers zeropoint nullcmd "
        "stealthdrone fakeout neuraltheft wingman nightfall"),
    "Smokes": (
        "skysmoke darkcover nebula cosmicdivide poisoncloud toxicscreen viperspit cove hightide "
        "cloudburst ruse"),
    "Flashes": (
        "curveball flashpoint leer blindside paranoia flashdrive guidinglight dizzy arcrose"),
    "Damage and stall": (
        "snakebite hothands incendiary paintshells blastpack boombot showstopper shockbolt "
        "huntersfury aftershock faultline rollingthunder fragment moshpit meddle blaze gravitywell "
        "novapulse cascade guidedsalvo specialdelivery armageddon stimbeacon orbitalstrike "
        "relaybolt undercut thrash annihilation"),
}
CATEGORY_OF = {name: cat for cat, names in CATEGORIES.items() for name in names.split()}
AIRBORNE = {"updraft", "tailwind", "highgear", "blastpack", "gatecrash", "shroudedstep", "fromtheshadows"}
TIMES = {"setup": "buy phase", "early": "first 20 seconds", "mid": "20 to 40 seconds", "late": "after 40 seconds"}
NEEDED = {"rounds": "loadout_start", "kills": "killer_agent", "abilities": "agent", "loadouts": "weapons"}


def landmarks(rows):
    """Labels for a map: where each side starts, and up to three spike sites."""
    out = []
    for side, text in (("attacker", "Attackers start"), ("defender", "Defenders start")):
        xy = np.array([(x, y) for kind, x, y in rows if side_of(kind) == side], dtype=float)
        if len(xy) >= 5:
            out.append({"kind": side, "text": text, "x": round(float(np.median(xy[:, 0]))), "y": round(float(np.median(xy[:, 1])))})
    plants = np.array([(x, y) for kind, x, y in rows if kind == "spike"], dtype=float)
    total = len(plants)
    while len(plants) and sum(p["kind"] == "site" for p in out) < 3:
        far = np.hypot(plants[:, None, 0] - plants[None, :, 0], plants[:, None, 1] - plants[None, :, 1])
        group = far[np.argmax((far <= 1200).sum(axis=1))] <= 1200
        if group.sum() < max(3, 0.08 * total):
            break
        middle = np.median(plants[group], axis=0)
        out.append({"kind": "site", "text": "Spike site", "x": round(float(middle[0])), "y": round(float(middle[1]))})
        plants = plants[np.hypot(*(plants - middle).T) > 2000]
    return out


# Which letter belongs to which site, on a map drawn with north at the top.
# "up" lists the sites from top to bottom, "across" from left to right. Checked against written map guides.
SITE_ORDER = {
    "abyss": ("up", "AB"), "ascent": ("up", "AB"), "bind": ("across", "BA"), "breeze": ("across", "BA"),
    "corrode": ("up", "AB"), "fracture": ("across", "BA"), "haven": ("up", "ABC"), "icebox": ("up", "BA"),
    "lotus": ("across", "CBA"), "pearl": ("across", "BA"), "split": ("up", "AB"), "summit": ("across", "BA"),
    "sunset": ("across", "BA"),
}


def letter_sites(name, places):
    """Turns "Spike site" into "A site". Left alone if a map is new or one of its sites was not found."""
    way, letters = SITE_ORDER.get(name, ("up", ""))
    sites = sorted((p for p in places if p["kind"] == "site"), key=lambda p: -p["x"] if way == "up" else p["y"])
    if len(sites) == len(letters):
        for p, letter in zip(sites, letters):
            p["text"] = f"{letter} site"
    return places


def uses(text):
    """"trapwire:2;cyber-cage:1" as a dictionary."""
    return {name: int(n) for name, _, n in (part.rpartition(":") for part in (text or "").split(";") if part)}


class MissingData(Exception):
    pass


def category(ability):
    return CATEGORY_OF.get(re.sub(r"[^a-z0-9]", "", ability.lower()), "Movement, healing and other")


def side_of(text):
    """The data may say attacker, attackers, attack... Use one spelling."""
    text = text.strip().lower()
    return "attacker" if text.startswith("att") else "defender" if text.startswith("def") else text


def tidy(cells):
    """Drop small islands, such as a player falling off the map. Squares up to
    2 m apart count as connected, so thin or rarely used routes are kept."""
    left, islands = set(cells), []
    near = [(a, b) for a in range(-2, 3) for b in range(-2, 3) if a or b]
    while left:
        queue, island = [left.pop()], set()
        while queue:
            x, y = queue.pop()
            island.add((x, y))
            for a, b in near:
                if (x + a, y + b) in left:
                    left.remove((x + a, y + b))
                    queue.append((x + a, y + b))
        islands.append(island)
    biggest = max(map(len, islands), default=0)
    return set().union(*(i for i in islands if len(i) > 1 and len(i) * 100 >= biggest))


def ground(cells, seen):
    """Height of each floor square in metres, from the heights of ability casts.

    A low value is used per square, because players also cast while jumping.
    Squares without casts take the weighted average of the ones around them.
    """
    if not cells:
        return []
    pad = 3
    x0, y0 = min(x for x, _ in cells) - pad, min(y for _, y in cells) - pad
    shape = (max(x for x, _ in cells) - x0 + pad + 1, max(y for _, y in cells) - y0 + pad + 1)
    total, weight = np.zeros(shape), np.zeros(shape)
    for (x, y), heights in seen.items():
        if (x, y) in cells and heights:
            total[x - x0, y - y0] = sorted(heights)[len(heights) // 4]
            weight[x - x0, y - y0] = 1
    if weight.sum() < 20:
        return [[x, y, 0] for x, y in sorted(cells)]

    def blur(a, sigma):
        reach = int(3 * sigma)
        k = np.exp(-0.5 * (np.arange(-reach, reach + 1) / sigma) ** 2)
        for axis in (0, 1):
            a = np.apply_along_axis(lambda row: np.convolve(row, k)[reach:-reach], axis, a)
        return a

    result, done = np.zeros(shape), np.zeros(shape, dtype=bool)
    for sigma in (1.5, 3.5, 8, 25):  # look further away only where nothing is near
        near = blur(weight, sigma)
        use = ~done & (near > 0.35)
        result[use] = (blur(total, sigma)[use] / near[use])
        done |= use
    result[~done] = np.median(total[weight > 0])
    result = blur(result * 1.0, 1.0) / blur(np.ones(shape), 1.0)
    values = {(x, y): result[x - x0, y - y0] / 100 for x, y in cells}
    low, high = np.percentile(list(values.values()), [1, 99])
    return [[x, y, round(float(min(max(h, low), high) - low), 2)] for (x, y), h in sorted(values.items())]


def number(text):
    try:
        return float(text)
    except (TypeError, ValueError):
        return None


def time_of(seconds):
    if seconds is None:
        return "setup"
    return "early" if seconds < 20 else "mid" if seconds < 40 else "late"


class Track:
    """Positions kept as text until someone watches that round: there are very many."""
    __slots__ = ("text",)

    def __init__(self, text):
        self.text = text

    def __iter__(self):
        return (tuple(map(float, part.split(","))) for part in self.text.split(";") if part)


class Store:
    """The parsed tables, held in memory and ready to filter."""

    def __init__(self, folder):
        tables = {}
        for name, column in NEEDED.items():
            path = Path(folder) / f"{name}.csv"
            if not path.exists():
                raise MissingData(f"{name}.csv was not found.")
            with open(path, newline="", encoding="utf-8") as f:
                tables[name] = list(csv.DictReader(f))
            if not tables[name] or column not in tables[name][0]:
                raise MissingData(f"{name}.csv is empty or from an older parser.")

        self.round_rows = tables["rounds"]
        self.team_names, self.rounds, self.floor = {}, {}, defaultdict(set)
        self.sides_in_data = Counter(r["side"] or "blank" for r in tables["rounds"])
        for r in tables["rounds"]:
            self.team_names[r["team_id"]] = r["team"]
            self.rounds[self.key(r)] = {
                "map": r["map"], "team": r["team_id"], "side": side_of(r["side"]), "buy": r["buy_type"],
                "patch": r["patch"], "started": r.get("started_at", ""), "won": r["won"] == "1", "agents": set(), "players": set(),
                "pairs": set(), "guns": {}, "kit": {}, "comp": "", "value": number(r.get("loadout_value")), "money": number(r.get("money_after_buy")), "win_type": r.get("win_type", ""),
                "league": "gc" if "game changers" in r.get("event", "").lower() else "vct"}
        for r in tables["loadouts"]:
            info = self.rounds.get(self.key(r))
            if info:
                info["agents"].add(r["agent"])
                info["players"].add(r["player"])
                info["pairs"].add((r["player"], r["agent"]))
                info["guns"][r["player_id"]] = (r["player"], r["agent"], r["weapons"].split(";"))
                if "left" in r:  # armour, abilities when the round went live, and those never used
                    info["kit"][r["player_id"]] = (number(r["armor"]) or 0, uses(r["abilities"]), uses(r["left"]))

        for info in self.rounds.values():
            info["comp"] = ";".join(sorted(a for a in info["agents"] if a))
        self.casts, lengths, heights = [], [], defaultdict(lambda: defaultdict(list))
        for r in tables["abilities"]:
            x, y, info = number(r["x"]), number(r["y"]), self.rounds.get(self.key(r))
            if x is None or y is None or info is None:
                continue
            seconds = number(r["seconds_into_round"])
            ax, ay, az = (number(r[c]) for c in ("aim_x", "aim_y", "aim_z"))
            if None not in (ax, ay, az):
                lengths.append(math.sqrt(ax * ax + ay * ay + az * az))
            self.casts.append({
                "round": self.key(r), "info": info, "x": x, "y": y, "aim": (ax, ay),
                "player": r["player"], "player_id": r["player_id"], "agent": r["agent"], "ability": r["ability"],
                "category": category(r["ability"]), "seconds": seconds, "time": time_of(seconds)})
            self.floor[r["map"]].add((int(x // 100), int(y // 100)))
            z = number(r["z"])
            if z is not None and re.sub(r"[^a-z]", "", r["ability"].lower()) not in AIRBORNE:
                heights[r["map"]][(int(x // 100), int(y // 100))].append(z)
        self.casts_by_round = defaultdict(list)
        for c in self.casts:
            self.casts_by_round[c["round"][:4]].append(c)
        self.kills = [r for r in tables["kills"] if r["round"]]
        for r in self.kills:
            for who in ("killer", "victim"):
                x, y = number(r[f"{who}_x"]), number(r[f"{who}_y"])
                if x is not None and y is not None:
                    self.floor[r["map"]].add((int(x // 100), int(y // 100)))
        floor_file = Path(folder) / "map_floor.csv"
        self.full_floor = floor_file.exists()
        if self.full_floor:
            with open(floor_file, newline="", encoding="utf-8") as f:
                for r in csv.DictReader(f):
                    self.floor[r["map"]].add((int(r["x"]), int(r["y"])))
        self.tracks, self.moments = {}, defaultdict(list)
        if (Path(folder) / "tracks.csv").exists():
            with open(Path(folder) / "tracks.csv", newline="", encoding="utf-8") as f:
                for r in csv.DictReader(f):
                    self.tracks[(r["series_id"], r["session"], r["game_id"], r["round"], r["player_id"])] = Track(r["track"])
        if (Path(folder) / "moments.csv").exists():
            with open(Path(folder) / "moments.csv", newline="", encoding="utf-8") as f:
                for r in csv.DictReader(f):
                    self.moments[(r["series_id"], r["session"], r["game_id"], r["round"])].append(
                        {"t": float(r["seconds"]), "kind": r["kind"], "player": r["player_id"], "x": number(r["x"]), "y": number(r["y"])})
        self.hits, self.has_hits = defaultdict(list), (Path(folder) / "hits.csv").exists()
        if self.has_hits:
            with open(Path(folder) / "hits.csv", newline="", encoding="utf-8") as f:
                for sid, session, game, n, t, a, ax, ay, v, vx, vy, source, part, damage, health in islice(csv.reader(f), 1, None):
                    self.hits[(sid, session, game, n)].append({"t": float(t), "by": a, "on": v, "x": number(ax), "y": number(ay), "x2": number(vx), "y2": number(vy),
                                                               "source": source, "part": part, "damage": int(damage or 0), "health": number(health)})
        place_file, self.places = Path(folder) / "places.csv", {}
        if place_file.exists():
            found = defaultdict(list)
            with open(place_file, newline="", encoding="utf-8") as f:
                for r in csv.DictReader(f):
                    found[r["map"]].append((r["kind"], float(r["x"]), float(r["y"])))
            self.places = {name: letter_sites(name, landmarks(rows)) for name, rows in found.items()}
        self.floor = {name: tidy(cells) or cells for name, cells in self.floor.items()}
        self.ground = {name: ground(cells, heights[name]) for name, cells in self.floor.items()}
        self.shapes = Shapes(folder, self.ground)
        # Only draw aim lines if the numbers really are directions (length about 1)
        good = sum(0.9 < n < 1.1 for n in lengths)
        self.aim_ok = bool(lengths) and good / len(lengths) > 0.9

    @staticmethod
    def key(r):
        return (r["series_id"], r["session"], r["game_id"], r["round"], r["team_id"])

    @staticmethod
    def fits(info, f, skip=()):
        """Does a round match the filters? 'save' covers eco and light buys."""
        for name in ("map", "team", "side", "patch", "comp"):
            if f.get(name) and name not in skip and info[name] != f[name]:
                return False
        if f.get("buy") and info["buy"] != f["buy"] and not (f["buy"] == "save" and info["buy"] in ("eco", "light")):
            return False
        return not f.get("before") or info["started"] < f["before"]

    def is_us(self, team):
        """Cloud9 and Cloud9 GC: the teams this tool is for."""
        return self.team_names.get(team, "").lower().startswith("cloud9")

    def comps(self, f):
        """The agent line-ups used in rounds that match every other filter."""
        found = Counter(i["comp"] for i in self.rounds.values() if i["comp"] and self.fits(i, f, ("comp",)))
        return [{"value": c, "count": n} for c, n in found.most_common(12)]

    def where(self, map_name, x, y):
        """A place in words, from the nearest landmark."""
        near = sorted((math.hypot(p["x"] - x, p["y"] - y) / 100, p["kind"], p["text"]) for p in self.places.get(map_name, []))
        sites = [(d, "a spike site" if text == "Spike site" else text) for d, kind, text in near if kind == "site"]
        if sites and sites[0][0] < 12:
            return f"on {sites[0][1]}"
        if near and near[0][1] != "site" and near[0][0] < 15:
            return f"at the {near[0][1]}s' start"
        if sites and sites[0][0] < 28:
            return f"just outside {sites[0][1]}"
        starts = {kind: d for d, kind, _ in near if kind != "site"}
        if len(starts) == 2:
            a, d = starts["attacker"], starts["defender"]
            return "between the spike sites" if 0.7 < a / d < 1.4 else "on the attackers' side of the map" if a < d else "on the defenders' side of the map"
        return ""

    def thumb(self, map_name):
        """A tiny outline of the map, in units of 3 metres."""
        return self.shapes.thumb(map_name) or sorted({(x // 3, y // 3) for x, y in self.floor.get(map_name, ())})

    def options(self):
        rounds = Counter((i["team"], i["map"]) for i in self.rounds.values())
        teams = Counter()
        for (team, _), n in rounds.items():
            teams[team] += n
        names = Counter(self.team_names.values())
        label = lambda t: self.team_names[t] if names[self.team_names[t]] == 1 else f"{self.team_names[t]} ({t})"
        return {
            "teams": [{"id": t, "name": label(t), "rounds": n, "us": self.is_us(t)} for t, n in
                      sorted(teams.items(), key=lambda kv: label(kv[0]).lower())],
            "maps": {t: [m for (tt, m), _ in rounds.most_common() if tt == t] for t in teams},
            "map_rounds": {t: {m: n for (tt, m), n in rounds.items() if tt == t} for t in teams},
            "all_maps": [m for m, _ in Counter(i["map"] for i in self.rounds.values()).most_common()],
            "categories": list(CATEGORIES) + ["Movement, healing and other"],
            "matches": len({k[0] for k in self.rounds}),
            "places": self.places, "thumbs": {m: self.thumb(m) for m in {i["map"] for i in self.rounds.values()}},
        }

    def query(self, f):
        """f holds any of: map, team, side, category, agent, player, ability, buy, time, patch."""
        def round_ok(i, skip=()):
            return self.fits(i, f, skip)

        everything = ("category", "agent", "player", "ability")
        in_rounds = [c for c in self.casts if round_ok(c["info"])]
        names = ("category", "agent", "player", "ability", "time")
        casts = [c for c in in_rounds if all(not f.get(n) or c[n] == f[n] for n in names)]

        # A fair base: only rounds where the team could have used this utility
        chosen = [i for i in self.rounds.values() if round_ok(i)]
        if f.get("player") and f.get("agent"):
            chosen = [i for i in chosen if (f["player"], f["agent"]) in i["pairs"]]
        elif f.get("player"):
            chosen = [i for i in chosen if f["player"] in i["players"]]
        elif f.get("agent"):
            chosen = [i for i in chosen if f["agent"] in i["agents"]]
        played = len(chosen)
        owners = {c["agent"] for c in in_rounds if (not f.get("ability") or c["ability"] == f["ability"])
                  and (not f.get("category") or c["category"] == f["category"])}
        if (f.get("ability") or f.get("category")) and not f.get("agent"):
            chosen = [i for i in chosen if i["agents"] & owners]

        def choices(name):
            others = [n for n in names if n != name]
            found = Counter(c[name] for c in in_rounds if all(not f.get(n) or c[n] == f[n] for n in others))
            return [{"value": v, "count": n} for v, n in found.most_common() if v]

        return {
            "casts": [[round(c["x"]), round(c["y"])] + (self._aim(c["aim"])) +
                      [c["player"], c["agent"], c["ability"], int(c["round"][3]), c["seconds"]] for c in casts],
            "rounds": len(chosen), "played": played, "rounds_used": len({c["round"] for c in casts}),
            "matches": len({c["round"][0] for c in casts}), "few": len(chosen) < FEW_ROUNDS,
            "base_agent": f.get("agent") or (next(iter(owners)) if len(owners) == 1 and
                                             (f.get("ability") or f.get("category")) else ""),
            "spots": find_spots(casts if f.get("time") == "setup" else [c for c in casts if not at_start(c)], len(chosen)),
            "spot_radius": SPOT_RADIUS,
            "timeline": timeline(c["seconds"] for c in in_rounds
                                 if all(not f.get(n) or c[n] == f[n] for n in everything)),
            "floor": self.ground.get(f.get("map"), []), "aim_ok": self.aim_ok,
            "choices": {n: choices(n) for n in ("agent", "player", "ability")}, "comps": self.comps(f),
            "patches": sorted({i["patch"] for i in self.rounds.values() if round_ok(i, ("patch",)) and i["patch"]}),
        }

    def _aim(self, aim):
        ax, ay = aim
        if not self.aim_ok or ax is None or ay is None:
            return [0, 0]
        size = math.hypot(ax, ay)
        return [round(ax / size, 2), round(ay / size, 2)] if size > 0.05 else [0, 0]


def at_start(cast):
    """Attackers all stand at their start before the round and just after, so
    casts from there say nothing about where they like to play."""
    return cast["info"]["side"] == "attacker" and (cast["seconds"] is None or cast["seconds"] < 5)


def timeline(times):
    """Counts for the time bar: the buy phase, then 5-second steps up to 100 seconds."""
    bars = [0] * 21
    for t in times:
        bars[0 if t is None else 1 + min(19, max(0, int(t // 5)))] += 1
    return bars


def find_spots(casts, base, top=3, least=3):
    """The places used in the most different rounds. Repeated casts in a round count once."""
    if not casts:
        return []
    xy = np.array([[c["x"], c["y"]] for c in casts], dtype=float)
    ids = {}
    rounds = np.array([ids.setdefault(c["round"], len(ids)) for c in casts])
    centres = np.unique((xy // 200).astype(int), axis=0) * 200.0 + 100
    free, spots = np.ones(len(casts), dtype=bool), []

    def near(point):
        return free & (np.hypot(*(xy - point).T) <= SPOT_RADIUS)

    while len(spots) < top and len(centres):
        counts = [len(np.unique(rounds[near(c)])) for c in centres]
        members = near(centres[int(np.argmax(counts))])
        middle = xy[members].mean(axis=0) if members.any() else None
        if middle is None or max(counts) < least:
            break
        if len(np.unique(rounds[near(middle)])) < max(counts):
            middle = centres[int(np.argmax(counts))]  # keep the centre that covers more rounds
        members = near(middle)
        inside = [c for c, m in zip(casts, members) if m]
        used = len({c["round"] for c in inside})
        times = sorted(c["seconds"] for c in inside if c["seconds"] is not None)
        setup = sum(c["seconds"] is None for c in inside)
        spots.append({
            "x": round(float(middle[0])), "y": round(float(middle[1])), "rounds": used, "of": base,
            "ability": Counter(c["ability"] for c in inside).most_common(1)[0][0],
            "agent": Counter(c["agent"] for c in inside).most_common(1)[0][0],
            "players": [p for p, _ in Counter(c["player"] for c in inside).most_common(2)],
            "when": "setup" if setup * 2 >= len(inside) else round(times[len(times) // 2]),
        })
        free &= ~members
        centres = centres[np.hypot(*(centres - middle).T) > 2 * SPOT_RADIUS]
    return spots
