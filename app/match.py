"""Replays a real round: who was where, who shot whom, and when.

GRID gives a player's position whenever something happens to them, and for
everyone a few times a round. Between two known positions the walk is estimated:
the shortest way over the map's floor, arriving on time.
"""
import heapq
import math
from collections import defaultdict

import numpy as np

from app.players import role
from app.utility import number

RUN = 5.4  # metres per second
GUNS = set("classic shorty frenzy ghost sheriff bandit stinger spectre bucky judge bulldog guardian phantom vandal marshal outlaw operator ares odin".split())


# From the smallest to the largest: a player with several weapons mostly holds the largest
SIZE = "classic shorty frenzy ghost bandit sheriff stinger spectre bucky judge bulldog marshal outlaw guardian ares odin phantom vandal operator".split()


def best(guns):
    """The main weapon out of everything a player carries."""
    return max((g for g in guns if g in SIZE), key=SIZE.index, default="")


def merged(hits):
    """Burning and poison arrive as many small hits: one line for each."""
    out = []
    for h in hits:
        last = next((q for q in reversed(out) if q["by"] == h["by"] and q["on"] == h["on"]), None)
        if h["source"] not in GUNS and last and last["source"] == h["source"] and h["t"] - last["end"] < 1.5:
            last.update(damage=last["damage"] + h["damage"], health=h["health"], end=h["t"])
        else:
            out.append(h | {"end": h["t"]})
    return out


class Matches:
    def __init__(self, store, players):
        self.store, self.names = store, players.names
        self.floors, self.done, self.shots = {}, {}, {}
        self.games = defaultdict(dict)   # game id -> round number -> team keys
        for key in store.rounds:
            self.games["|".join(key[:3])].setdefault(int(key[3]), []).append(key)
        self.kills, self.casts = defaultdict(list), store.casts_by_round
        for r in store.kills:
            self.kills[(r["series_id"], r["session"], r["game_id"], r["round"])].append(r)

    def list(self):
        out = []
        for gid, rounds in self.games.items():
            keys = next(iter(rounds.values()))
            infos = [self.store.rounds[k] for k in keys]
            wins = {i["team"]: sum(self.store.rounds[k]["won"] for ks in rounds.values() for k in ks if k[4] == i["team"]) for i in infos}
            out.append({"id": gid, "map": infos[0]["map"], "started": min(i["started"] for i in infos), "rounds": len(rounds),
                        "teams": [{"id": i["team"], "name": self.store.team_names[i["team"]], "won": wins[i["team"]]} for i in infos]})
        return {"games": sorted(out, key=lambda g: g["started"], reverse=True), "tracks": bool(self.store.tracks)}

    def rounds(self, gid):
        if gid not in self.games:
            return None
        out = []
        for n, keys in sorted(self.games[gid].items()):
            winner = next((k[4] for k in keys if self.store.rounds[k]["won"]), None)
            out.append({"round": n, "winner": winner, "side": self.store.rounds[keys[0]]["side"], "kills": len(self.kills[keys[0][:4]])})
        info = self.store.rounds[self.games[gid][out[0]["round"]][0]]
        return {"rounds": out, "map": info["map"], "floor": self.store.ground.get(info["map"], []), "duels": self.duels(info["map"])}

    def duels(self, name):
        """Where gun kills happened on this map, to check the blind spots against."""
        if name not in self.shots:
            rows = [[number(r[c]) for c in ("killer_x", "killer_y", "victim_x", "victim_y")] for r in self.store.kills
                    if r["map"] == name and r["weapon"] in GUNS]
            rows = [[round(v) for v in row] for row in rows if None not in row]
            self.shots[name] = rows[::max(1, len(rows) // 900 + 1)] if len(rows) > 900 else rows
        return self.shots[name]

    def round(self, gid, n):
        if (gid, n) in self.done:
            return self.done[(gid, n)]
        keys = self.games.get(gid, {}).get(n)
        if not keys:
            return None
        short, name = keys[0][:4], self.store.rounds[keys[0]]["map"]
        known, died = defaultdict(list), {}  # known: exact places. Fed by casts and kills; the feed's own positions join later
        kills = []
        for r in sorted(self.kills[short], key=lambda r: number(r["seconds_into_round"]) or 0):
            t = number(r["seconds_into_round"])
            spot = [number(r[c]) for c in ("killer_x", "killer_y", "victim_x", "victim_y")]
            if t is None:
                continue
            if None in spot:  # nobody to show, but the victim still stops here
                died.setdefault(r["victim_id"], t)
                if None not in spot[2:]:
                    known[r["victim_id"]].append((t, spot[2], spot[3]))
                continue
            known[r["killer_id"]].append((t, spot[0], spot[1]))
            known[r["victim_id"]].append((t, spot[2], spot[3]))
            died.setdefault(r["victim_id"], t)
            kills.append({"t": t, "killer": r["killer_id"], "victim": r["victim_id"], "gun": r["weapon"], "x": spot[0], "y": spot[1],
                          "x2": spot[2], "y2": spot[3], "metres": round(math.hypot(spot[0] - spot[2], spot[1] - spot[3]) / 100)})
        casts = []
        for c in self.casts[short]:
            t = c["seconds"]
            if t is None:
                continue
            known[c["player_id"]].append((t, c["x"], c["y"]))
            ax, ay = self.store._aim(c["aim"])
            casts.append({"t": t, "player": c["player_id"], "ability": c["ability"], "kind": c["category"], "x": round(c["x"]), "y": round(c["y"]), "ax": ax, "ay": ay})
        people = []
        for key in keys:
            info = self.store.rounds[key]
            for pid, (player, agent, guns) in info["guns"].items():
                ways = self.ways(name)
                feed = [m for m in self.store.tracks.get((*short, pid), []) if not ways or ways.inside(m[1], m[2])]  # it sometimes parks people far outside the map
                marks = join_marks(feed, known[pid], died.get(pid, 1e9) + 0.05)
                if marks:
                    people.append({"id": pid, "name": player, "agent": agent, "role": role(agent), "team": info["team"], "side": info["side"],
                                   "gun": best(guns), "died": died.get(pid), "known": len({round(m[0]) for m in marks}),
                                   "path": self.walk(name, marks)})
        paths = {p["id"]: p["path"] for p in people}

        def level(pid, t, x, y):  # which floor somebody was on
            before = [q for q in paths.get(pid, []) if q[0] <= t + 0.05]
            return round(ways.height(x, y, before[-1][3] if before else None)) if ways else 0
        ways = self.ways(name)
        for k in kills:
            k["z"], k["z2"] = level(k["killer"], k["t"], k["x"], k["y"]), level(k["victim"], k["t"], k["x2"], k["y2"])
        hits = []
        for h in merged(sorted(self.store.hits.get(short, []), key=lambda h: h["t"])):
            if None not in (h["x"], h["y"], h["x2"], h["y2"]):
                hits.append({k: h[k] for k in ("t", "by", "on", "source", "part", "damage", "health")} | {
                    "x": round(h["x"]), "y": round(h["y"]), "z": level(h["by"], h["t"], h["x"], h["y"]), "x2": round(h["x2"]), "y2": round(h["y2"]), "z2": level(h["on"], h["t"], h["x2"], h["y2"]),
                    "gun": h["source"] in GUNS})
        end = max([k["t"] for k in kills] + [c["t"] for c in casts] + [m[0] for p in people for m in p["path"]] + [10]) + 2
        events = [e for e in self.store.moments.get(short, []) if e["t"] <= end + 5]
        answer = {"players": people, "kills": kills, "hits": hits, "casts": sorted(casts, key=lambda c: c["t"]), "events": events, "length": round(end, 1),
                  "winner": next((k[4] for k in keys if self.store.rounds[k]["won"]), None)}
        if len(self.done) > 60:
            self.done.clear()
        self.done[(gid, n)] = answer
        return answer

    # ---- estimating the walk between two known positions
    def ways(self, name):
        if name not in self.floors:
            shape = self.store.shapes.get(name)
            self.floors[name] = Ways(*shape[:5]) if shape else None
        return self.floors[name]

    def walk(self, name, marks):
        """[seconds, x, y, height in cm] along the estimated walk."""
        ways = self.ways(name)
        if not ways:
            return [[round(t, 2), round(x), round(y), 0] for t, x, y in marks]
        z = ways.height(marks[0][1], marks[0][2])
        path = [(*marks[0], z)]
        for a, b in zip(marks, marks[1:]):
            gap, far = b[0] - a[0], math.hypot(b[1] - a[1], b[2] - a[2]) / 100
            if gap <= 0 or far < 0.6:
                z = ways.height(b[1], b[2], z)
                path.append((*b, z))
                continue
            route = ways.route(a[1:], z, b[1:])
            steps = [math.dist(p[:2], q[:2]) / 100 for p, q in zip(route, route[1:])]
            length = sum(steps) or 0.01
            if length / gap > 11:  # nobody runs that fast: a teleport or a dash
                z = ways.height(b[1], b[2], z)
                path += [(b[0] - 0.02, *path[-1][1:]), (*b, z)]
                continue
            begin = max(a[0], b[0] - length / RUN)  # wait first, then run and arrive on time
            if begin > a[0] + 0.1:
                path.append((begin, a[1], a[2], z))
            walked = 0
            for p, step in zip(route[1:], steps):
                walked += step
                path.append((begin + (b[0] - begin) * walked / length, *p))
            z = route[-1][2]
        return [[round(t, 2), round(x), round(y), round(z)] for t, x, y, z in path]


def join_marks(feed, exact, end):
    """All usable positions of one player, in order. The feed repeats an old position
    until it has a new one, so only the first time a position appears is trusted, and
    not at all right beside an exact one."""
    exact = sorted({(max(0, t), x, y) for t, x, y in exact if t <= end})
    fresh, last = [], None
    for t, x, y in sorted(feed):
        if t > end:
            break
        if last is None or math.dist(last, (x, y)) > 60:
            fresh.append((max(0, t), x, y))
        last = (x, y)
    times = [m[0] for m in exact]
    keep = [m for m in fresh if not any(abs(m[0] - t) < 1.2 for t in times) or m[0] == 0 and not (times and times[0] == 0)]
    out = []
    for m in sorted(keep + exact):
        if out and m not in exact and math.dist(out[-1][1:], m[1:]) / 100 > 8 * max(0.1, m[0] - out[-1][0]) and m[0] - out[-1][0] < 1.2:
            continue  # a late update that no run could explain
        out.append(m)
    return out


class Ways:
    """Finds the shortest way over the real floors of a map: up stairs, round
    walls, and down from ledges. Works on squares of 60 cm, on up to two levels."""
    STEP = 3

    def __init__(self, corner, cell, kind, h0, h1):
        n = self.STEP
        self.cell, self.corner = cell, corner
        can = np.isin(kind, (1, 2, 6))
        self.can, self.low, self.up = can, h0.astype(int), h1.astype(int)
        middle = np.s_[n // 2::n, n // 2::n]
        self.nodes = np.where(can[middle], self.low[middle], -32000).tolist()
        self.upper = self.up[middle].tolist()
        self.size, self.known = (len(self.nodes), len(self.nodes[0])), {}

    def square(self, x, y):
        return int(x // self.cell) - int(self.corner[0]), int(y // self.cell) - int(self.corner[1])

    def inside(self, x, y):
        a, b = self.square(x, y)
        return 0 <= a < self.can.shape[0] and 0 <= b < self.can.shape[1]

    def height(self, x, y, near=None):
        """Floor height at a place. near = the height before, to choose between two floors."""
        a, b = self.square(x, y)
        if not (0 <= a < self.can.shape[0] and 0 <= b < self.can.shape[1]):
            return near or 0
        low, up = int(self.low[a, b]), int(self.up[a, b])
        if up > -32000 and (low == -32000 or near is not None and abs(up - near) < abs(low - near)):
            return up
        return low if low > -32000 else near or 0

    def straight(self, a, z, b):
        """Walks in a straight line if nothing is in the way. Returns the height at the end, or None."""
        n = max(1, int(math.dist(a, b) / 15))
        for i in range(1, n + 1):
            x, y = a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n
            p, q = self.square(x, y)
            if not (0 <= p < self.can.shape[0] and 0 <= q < self.can.shape[1]):
                return None
            here = self.height(x, y, z)
            if not (self.can[p, q] or self.up[p, q] > -32000) or here - z > 45 or z - here > 120:
                return None
            z = here
        return z

    def closest(self, x, y):
        a, b = (v // self.STEP for v in self.square(x, y))
        for r in range(0, 5):
            ring = [(p, q) for p in range(a - r, a + r + 1) for q in range(b - r, b + r + 1)
                    if max(abs(p - a), abs(q - b)) == r and 0 <= p < self.size[0] and 0 <= q < self.size[1]
                    and (self.nodes[p][q] > -32000 or self.upper[p][q] > -32000)]
            if ring:
                return min(ring, key=lambda s: math.dist(s, (a, b)))
        return None

    def place(self, node):
        n = self.STEP
        return (node[0] * n + n // 2 + int(self.corner[0]) + 0.5) * self.cell, (node[1] * n + n // 2 + int(self.corner[1]) + 0.5) * self.cell

    def route(self, a, z, b):
        end = self.straight(a, z, b)
        if end is not None:
            return [(*a, z), (*b, end)]
        start, goal = self.closest(*a), self.closest(*b)
        middle = self.search(start, z, goal) if start and goal else None
        if not middle:
            return [(*a, z), (*b, self.height(*b, z))]
        points, out, i = [(*a, z)] + [(*self.place(s), s[2]) for s in middle], [(*a, z)], 0
        points.append((*b, self.height(*b, middle[-1][2])))
        while i < len(points) - 1:  # keep only the corners, so nobody walks in zigzags
            j = min(len(points) - 1, i + 24)
            while j > i + 1 and self.straight(points[i][:2], points[i][2], points[j][:2]) is None:
                j -= max(1, (j - i) // 4)
            j = max(j, i + 1)
            out.append(points[j])
            i = j
        return out

    def search(self, start, z, goal):
        low, up = self.nodes[start[0]][start[1]], self.upper[start[0]][start[1]]
        first = (*start, up if up > -32000 and (low == -32000 or abs(up - z) < abs(low - z)) else low)
        if (first, goal) in self.known:
            return self.known[(first, goal)]
        best, came, todo, found = {first: 0}, {}, [(0, first)], None
        while todo and len(best) < 26000:
            _, now = heapq.heappop(todo)
            if now[:2] == goal:
                found = now
                break
            for da, db in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
                p, q = now[0] + da, now[1] + db
                if not (0 <= p < self.size[0] and 0 <= q < self.size[1]):
                    continue
                if da and db and self.nodes[now[0] + da][now[1]] == -32000 and self.nodes[now[0]][now[1] + db] == -32000:
                    continue
                for there in (self.nodes[p][q], self.upper[p][q]):
                    if there == -32000:
                        continue
                    climb = there - now[2]
                    if climb > 200 or climb < -900:
                        continue
                    # walking is easy, jumping onto things and dropping down cost extra
                    cost = best[now] + (1.414 if da and db else 1) + (0 if climb < 72 else 8 if climb < 125 else 40) + (3 if climb < -110 else 0)
                    node = (p, q, there)
                    if cost < best.get(node, 1e9):
                        best[node], came[node] = cost, now
                        heapq.heappush(todo, (cost + math.dist((p, q), goal), node))
        path = None
        if found:
            path = [found]
            while path[-1] in came:
                path.append(came[path[-1]])
            path.reverse()
        if len(self.known) > 20000:
            self.known.clear()
        self.known[(first, goal)] = path
        return path
