"""Replays a real round: who was where, who shot whom, and when.

GRID gives a player's position whenever something happens to them, and for
everyone a few times a round. Between two known positions the walk is estimated:
the shortest way over the map's floor, arriving on time.
"""
import heapq
import math
from collections import defaultdict

from app.players import role
from app.utility import number

RUN = 5.4  # metres per second
GUNS = set("classic shorty frenzy ghost sheriff bandit stinger spectre bucky judge bulldog guardian phantom vandal marshal outlaw operator ares odin".split())


class Matches:
    def __init__(self, store, players):
        self.store, self.names = store, players.names
        self.floors, self.done, self.shots = {}, {}, {}
        self.games = defaultdict(dict)   # game id -> round number -> team keys
        for key in store.rounds:
            self.games["|".join(key[:3])].setdefault(int(key[3]), []).append(key)
        self.kills, self.casts = defaultdict(list), defaultdict(list)
        for r in store.kills:
            self.kills[(r["series_id"], r["session"], r["game_id"], r["round"])].append(r)
        for c in store.casts:
            self.casts[c["round"][:4]].append(c)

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
        known, died = defaultdict(list), {}
        for key in keys:
            for pid in self.store.rounds[key]["guns"]:
                known[pid] += self.store.tracks.get((*short, pid), [])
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
            casts.append({"t": t, "player": c["player_id"], "ability": c["ability"], "x": round(c["x"]), "y": round(c["y"]), "ax": ax, "ay": ay})
        people = []
        for key in keys:
            info = self.store.rounds[key]
            for pid, (player, agent, guns) in info["guns"].items():
                marks = sorted({(max(0, t), x, y) for t, x, y in known[pid] if t <= died.get(pid, 1e9) + 0.05})
                if marks:
                    people.append({"id": pid, "name": player, "agent": agent, "role": role(agent), "team": info["team"], "side": info["side"],
                                   "gun": guns[-1] if guns else "", "died": died.get(pid), "known": len({round(m[0]) for m in marks}),
                                   "path": self.walk(name, marks)})
        end = max([k["t"] for k in kills] + [c["t"] for c in casts] + [m[0] for p in people for m in p["path"]] + [10]) + 2
        events = [e for e in self.store.moments.get(short, []) if e["t"] <= end + 5]
        answer = {"players": people, "kills": kills, "casts": sorted(casts, key=lambda c: c["t"]), "events": events, "length": round(end, 1),
                  "winner": next((k[4] for k in keys if self.store.rounds[k]["won"]), None)}
        if len(self.done) > 60:
            self.done.clear()
        self.done[(gid, n)] = answer
        return answer

    # ---- estimating the walk between two known positions
    def floor(self, name):
        if name not in self.floors:
            cells = self.store.floor.get(name, set())
            self.floors[name] = {(x + a, y + b) for x, y in cells for a in (-1, 0, 1) for b in (-1, 0, 1)}
        return self.floors[name]

    def walk(self, name, marks):
        floor, path = self.floor(name), [marks[0]]
        for a, b in zip(marks, marks[1:]):
            gap, far = b[0] - a[0], math.hypot(b[1] - a[1], b[2] - a[2]) / 100
            if gap <= 0 or far < 2:
                path.append(b)
                continue
            route = [(a[1], a[2])] + route_between(floor, a, b) + [(b[1], b[2])]
            steps = [math.dist(p, q) / 100 for p, q in zip(route, route[1:])]
            length = sum(steps)
            begin = max(a[0], b[0] - length / RUN)  # wait first, then run and arrive on time
            if begin > a[0] + 0.1:
                path.append((begin, a[1], a[2]))
            walked = 0
            for p, step in zip(route[1:], steps):
                walked += step
                path.append((begin + (b[0] - begin) * walked / length, p[0], p[1]))
        return [[round(t, 2), round(x), round(y)] for t, x, y in path]


def clear(floor, a, b):
    n = max(1, int(math.dist(a, b) * 2))
    return all((int(a[0] + 0.5 + (b[0] - a[0]) * i / n), int(a[1] + 0.5 + (b[1] - a[1]) * i / n)) in floor for i in range(n + 1))


def route_between(floor, a, b):
    """Corners of the shortest way over the floor (A*), or nothing if it is a straight line."""
    start, goal = (int(a[1] // 100), int(a[2] // 100)), (int(b[1] // 100), int(b[2] // 100))
    if clear(floor, start, goal) or start not in floor or goal not in floor:
        return []
    best, came, todo = {start: 0}, {}, [(0, start)]
    while todo:
        _, now = heapq.heappop(todo)
        if now == goal:
            break
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                nxt = (now[0] + dx, now[1] + dy)
                if (dx or dy) and nxt in floor and (now[0] + dx, now[1]) in floor and (now[0], now[1] + dy) in floor:  # no cutting corners
                    cost = best[now] + math.hypot(dx, dy)
                    if cost < best.get(nxt, 1e9):
                        best[nxt], came[nxt] = cost, now
                        heapq.heappush(todo, (cost + math.dist(nxt, goal), nxt))
    if goal not in came:
        return []
    cells = [goal]
    while cells[-1] in came:
        cells.append(came[cells[-1]])
    cells.reverse()
    corners, i = [], 0
    while i < len(cells) - 1:  # keep only the corners, so nobody walks in zigzags
        j = len(cells) - 1
        while j > i + 1 and not clear(floor, cells[i], cells[j]):
            j -= 1
        corners.append(cells[j])
        i = j
    return [(x * 100 + 50, y * 100 + 50) for x, y in corners[:-1]]
