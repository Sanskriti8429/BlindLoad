"""The coach: learns from professional fights, then explains a player's deaths.

Two small models are trained on this computer from the loaded matches:
  round chance   how likely a team is to win the round, from who is alive, the side and the spike
  trade chance   how likely a teammate is to kill the killer within 5 seconds, from where everyone stood
The coach also counts what professionals do with their kills and abilities.
Both are logistic regressions, so every answer can be explained. The same facts are counted for
professionals and for the player, and only a clear difference is called a habit.
"""
import math
import threading
from bisect import bisect_right
from collections import defaultdict

import numpy as np

from app.match import GUNS, RUN, join_marks
from app.players import role
from app.utility import number

TRADE = 5      # seconds in which a teammate has to answer
FAR = 20       # metres from the nearest teammate that count as alone
CLOSE = 8      # metres: the distance we advise
STAY = 2, 3    # moved less than 2 m, within 3 seconds of an own kill
HANDS = 2      # seconds after an ability in which the gun is often not up yet
SETUP = 5      # seconds in which an ability still prepares a kill
ENOUGH = 5     # deaths needed before anything is called a habit
CAP = 60       # further away than this makes no difference


class Logistic:
    def fit(self, X, y, calm=3.0):
        X, y = np.asarray(X, float), np.asarray(y, float)
        self.mean, self.scale = X.mean(0), X.std(0) + 1e-9
        Z = np.c_[np.ones(len(X)), (X - self.mean) / self.scale]
        self.w, R = np.zeros(Z.shape[1]), np.eye(Z.shape[1]) * calm
        R[0, 0] = 0
        for _ in range(25):
            p = self.squash(Z @ self.w)
            step = np.linalg.solve((Z * (p * (1 - p))[:, None]).T @ Z + R, Z.T @ (y - p) - R @ self.w)
            self.w += step
            if np.abs(step).max() < 1e-6:
                break
        return self

    @staticmethod
    def squash(v):
        return 1 / (1 + np.exp(-np.clip(v, -30, 30)))

    def predict(self, X):
        X = np.atleast_2d(np.asarray(X, float))
        return self.squash(np.c_[np.ones(len(X)), (X - self.mean) / self.scale] @ self.w)


def round_row(us, them, attacking, planted):
    """One moment of a round, always seen from the attackers."""
    a, d = (us, them) if attacking else (them, us)
    gap = a - d
    return [a, d, gap, gap / max(1, min(a, d)), planted, planted * gap, a == 0, d == 0, a == 1, d == 1]


def trade_row(e):
    near = [min(CAP, m) for m in e["mates"][:2]] + [CAP] * (2 - len(e["mates"][:2]))
    return [near[0], math.log1p(near[0]), near[1], math.log1p(near[1]), e["us"] - 1, e["them"],
            sum(m < FAR for m in e["foes"]), e["side"] == "attacker", e["post"], e["us"] == e["them"] == 5]


# What can go wrong in a death: does it apply, and did it happen? None means it can't be told.
def alone(e):
    return None if e["us"] < 2 or not e["mates"] else e["mates"][0] > FAR


def untraded(e):
    return None if e["us"] < 2 or e["traded"] is None else not e["traded"]


def stayed(e):
    return None if e["after"] is None and not e["sure"] else e["after"] is not None and e["after"] <= STAY[1] and e["moved"] < STAY[0]


def ahead(e):  # a lead given away: more players alive, but nobody near
    return None if alone(e) is None else e["us"] > e["them"] and alone(e)


def first(e):
    return e["us"] == e["them"] == 5


def crowded(e):
    return None if not e["foes"] else sum(m < FAR for m in e["foes"]) > 1 + sum(m < FAR for m in e["mates"])


def unused(e):  # not one ability in the whole round
    return None if e["used"] is None else e["used"] == 0


def casting(e):  # caught with an ability in the hands instead of the gun
    return None if e["used"] is None else e["cast"] is not None and e["cast"] <= HANDS


MISTAKES = {"unused": unused, "casting": casting, "alone": alone, "untraded": untraded, "stayed": stayed, "ahead": ahead, "first": first, "crowded": crowded}


def where_at(marks, t):
    """An estimated place between two known ones: wait first, then run and arrive on time."""
    i = bisect_right([m[0] for m in marks], t) - 1
    if i < 0:
        return marks[0][1:]
    a = marks[i]
    if i + 1 >= len(marks):
        return a[1:]
    b = marks[i + 1]
    begin = max(a[0], b[0] - math.dist(a[1:], b[1:]) / 100 / RUN * 1.2)
    u = 0 if t <= begin else (t - begin) / max(0.01, b[0] - begin)
    return a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u


def learn(store):
    """Every death in the loaded matches, and every moment when the numbers changed."""
    kills, casts, sides = defaultdict(list), defaultdict(list), defaultdict(list)
    for r in store.kills:
        if number(r["seconds_into_round"]) is not None:
            kills[(r["series_id"], r["session"], r["game_id"], r["round"])].append(r)
    for c in store.casts:
        if c["seconds"] is not None:
            casts[c["round"][:4]].append((c["player_id"], c["seconds"], c["x"], c["y"]))
    for key, info in store.rounds.items():
        sides[key[:4]].append(info)
    deaths, moments, good = [], [], []
    for key, rows in kills.items():
        two = sides.get(key, [])
        if len(two) != 2 or any(len(i["guns"]) != 5 for i in two):
            continue
        team = {p: n for n, i in enumerate(two) for p in i["guns"]}
        rows.sort(key=lambda r: number(r["seconds_into_round"]))
        known, died = defaultdict(list), {}
        for r in rows:
            t = number(r["seconds_into_round"])
            for who in ("killer", "victim"):
                x, y = number(r[who + "_x"]), number(r[who + "_y"])
                if x is not None and y is not None:
                    known[r[who + "_id"]].append((t, x, y))
            died.setdefault(r["victim_id"], t)
        for p, t, x, y in casts[key]:
            known[p].append((t, x, y))
        marks = {p: join_marks(store.tracks.get((*key, p), []), known[p], died.get(p, 1e9) + 0.05) for p in team}
        plant = min((m["t"] for m in store.moments.get(key, []) if m["kind"] == "plant"), default=1e9)
        alive, dead, last = [5, 5], set(), {}
        throws = defaultdict(list)
        for p, t, _, _ in casts[key]:
            throws[p].append(t)
        for r in rows:
            t, a, v = number(r["seconds_into_round"]), r["killer_id"], r["victim_id"]
            if v in dead or v not in team:
                continue
            mine = team[v]
            moments.append((round_row(alive[0], alive[1], two[0]["side"] == "attacker", t > plant),
                            two[0]["won"] == (two[0]["side"] == "attacker")))
            x, y = number(r["victim_x"]), number(r["victim_y"])
            if a in team and team[a] != mine and r["weapon"] in GUNS:
                good.append({"opening": alive == [5, 5], "setup": any(0 <= t - c <= SETUP for c in throws[a]),
                             "trade": any(q["killer_id"] == v and q["victim_team_id"] == r["killer_team_id"] and 0 <= t - number(q["seconds_into_round"]) <= TRADE for q in rows if q is not r)})
            if a in team and team[a] != mine and r["weapon"] in GUNS and x is not None and y is not None:
                spots = {p: where_at(marks[p], t) for p in team if p not in dead and p != v and marks[p]}
                if None not in (number(r["killer_x"]), number(r["killer_y"])):
                    spots[a] = (number(r["killer_x"]), number(r["killer_y"]))
                far = sorted((math.dist(s, (x, y)) / 100, team[p] == mine) for p, s in spots.items())
                own, before = last.get(v), [c for c in throws[v] if c <= t]
                deaths.append({
                    "t": t, "killer": a, "victim": v, "gun": r["weapon"], "metres": next((d for d, friend in far if not friend), 0) if spots.get(a) is None else math.dist(spots[a], (x, y)) / 100,
                    "round": (*key, two[mine]["team"]), "info": two[mine], "side": two[mine]["side"], "agent": two[mine]["guns"][v][1], "us": alive[mine], "them": alive[1 - mine], "post": t > plant,
                    "mates": [d for d, friend in far if friend], "foes": [d for d, friend in far if not friend], "sure": True,
                    "after": t - own[0] if own else None, "moved": math.dist(own[1:], (x, y)) / 100 if own else 99, "x": x, "y": y,
                    "used": len(before), "cast": t - max(before) if before else None, "traded": any(q["victim_id"] == a and 0 <= number(q["seconds_into_round"]) - t <= TRADE and q["killer_team_id"] == r["victim_team_id"] for q in rows)})
            if a in team and number(r["killer_x"]) is not None and number(r["killer_y"]) is not None:
                last[a] = (t, number(r["killer_x"]), number(r["killer_y"]))
            dead.add(v)
            alive[mine] -= 1
    return deaths, moments, good


def count(deaths, test):
    told = [e for e in deaths if test(e) is not None]
    return sum(test(e) for e in told), len(told)


class Coach:
    def __init__(self, store):
        self.store, self.ready, self.lock = store, False, threading.Lock()

    def train(self):
        """Takes a few seconds, so it waits until somebody asks."""
        with self.lock:
            if self.ready:
                return self.ok
            self.deaths, moments, kills = learn(self.store)
            can = [e for e in self.deaths if e["us"] > 1 and e["mates"]]
            self.ok = len(can) >= 200 and len({e["traded"] for e in can}) == 2 and len({bool(m[1]) for m in moments}) == 2
            if self.ok:
                self.chance = Logistic().fit([m[0] for m in moments], [m[1] for m in moments])
                self.trade = Logistic().fit([trade_row(e) for e in can], [e["traded"] for e in can])
                self.usual = {k: (lambda c: c[0] / max(1, c[1]))(count(self.deaths, f)) for k, f in MISTAKES.items()}
                self.fair = dict(self.usual)  # some agents use abilities far less often than others, and we don't know the player's agent
                for k in ("unused", "casting"):
                    for who in {role(e["agent"]) for e in self.deaths}:
                        n, of = count([e for e in self.deaths if role(e["agent"]) == who], MISTAKES[k])
                        if of >= 200:
                            self.fair[k] = max(self.fair[k], n / of)
                self.style = {k: sum(e[k] for e in kills) / max(1, len(kills)) for k in ("opening", "trade", "setup")}
                self.size = {"deaths": len(self.deaths), "rounds": len({e["round"][:4] for e in self.deaths}), "matches": len({e["round"][0] for e in self.deaths})}
            self.ready = True
            return self.ok

    def win(self, us, them, side, post):
        """The team's chance of winning the round, 0 to 1."""
        if us <= 0 and not (post and side == "attacker"):
            return 0.0
        if them <= 0 and not (post and side == "defender"):
            return 1.0
        p = float(self.chance.predict(round_row(us, them, side == "attacker", post))[0])
        return p if side == "attacker" else 1 - p

    def explain(self, e):
        """One death: what it cost, how likely a trade was, and what a teammate nearby would have changed."""
        before, after = self.win(e["us"], e["them"], e["side"], e["post"]), self.win(e["us"] - 1, e["them"], e["side"], e["post"])
        out = {"before": round(before, 3), "after": round(after, 3), "cost": round(before - after, 3), "wrong": [k for k, f in MISTAKES.items() if f(e)]}
        if e["us"] > 1 and e["mates"]:
            closer = dict(e, mates=sorted([min(CLOSE, e["mates"][0]), *e["mates"][1:]]))
            now, then = (float(p) for p in self.trade.predict([trade_row(e), trade_row(closer)]))
            even = self.win(e["us"] - 1, e["them"] - 1, e["side"], e["post"])
            out |= {"mate": round(e["mates"][0]), "trade": round(now, 3), "trade_close": round(then, 3), "traded": e["traded"],
                    "gain": round(max(0, then - now) * max(0, even - after), 3)}
        return out

    def review(self, moments):
        """Coaching for the marked moments of one match. Moments without the facts are left out."""
        if not self.train():
            return None
        full = [m for m in moments if m.get("us")]
        deaths = [m for m in full if m["kind"] == "death"]
        for m in deaths:
            m["coach"] = self.explain(m)
        for m in full:
            if m["kind"] == "kill" and m["them"] > 0:
                m["swing"] = round(self.win(m["us"], m["them"] - 1, m["side"], m["post"]) - self.win(m["us"], m["them"], m["side"], m["post"]), 3)
        habits, good = [], []
        for name, test in MISTAKES.items():
            n, of = count(deaths, test)
            usual = self.usual[name]
            if of < ENOUGH:
                continue
            fair = self.fair[name]
            luck = sum(math.comb(of, k) * fair**k * (1 - fair)**(of - k) for k in range(n, of + 1))  # how often a pro would get here by chance
            mine = [m for m in deaths if test(m)]
            row = {"name": name, "n": n, "of": of, "usual": round(usual, 3), "times": [m["t"] for m in mine],
                   "cost": round(sum(m["coach"].get("gain", 0) if name in ("alone", "untraded") else m["coach"]["cost"] * max(0, 1 - usual * of / max(n, 1)) for m in mine), 3)}
            if n >= 3 and n / of > usual and luck < 0.1:
                habits.append(row | {"clear": luck < 0.03})
            elif of >= 8 and n / of < usual - 0.1:
                good.append(row)
        if any(h["name"] == "alone" for h in habits):  # being alone is why nobody trades: say it once
            habits = [h for h in habits if h["name"] != "untraded"]
        habits.sort(key=lambda h: (h["clear"], h["cost"]), reverse=True)
        kills = [m for m in full if "swing" in m]
        for m in kills:
            m["opening"], m["setup"] = m["us"] == m["them"] == 5, None if m["used"] is None else m["cast"] is not None and m["cast"] <= SETUP
        shape = {k: {"n": sum(bool(m[k]) for m in kills), "of": sum(m[k] is not None for m in kills), "usual": round(self.style[k], 3)} for k in ("opening", "trade", "setup")}
        return {"size": self.size, "deaths": len(deaths), "habits": habits[:3], "good": good[:2], "enough": len(deaths) >= ENOUGH, "needed": ENOUGH,
                "lost": round(sum(m["coach"]["cost"] for m in deaths), 3), "won": round(sum(m["swing"] for m in kills), 3), "kills": len(kills), "shape": shape | {"head": {"n": sum(m["head"] for m in kills), "of": len(kills)}},
                "abilities": dict(zip(("n", "of"), count(deaths, unused))) | {"usual": round(self.usual["unused"], 3)},
                "best": max(kills, key=lambda m: m["swing"], default=None), "worst": max(deaths, key=lambda m: m["coach"].get("gain", 0) or m["coach"]["cost"] / 50, default=None)}

    def team_habit(self, team, map_name, league):
        """Scouting: do an opponent's players die far from their team more or less often than others in their league?
        Counted on all maps. Of the mistakes above, this is the only one that came back in a team's other matches
        when we split them in two (see the methodology), so it is the only one we say about a team."""
        if not self.train():
            return None
        same = [e for e in self.deaths if e["info"]["league"] == league]
        mine, rest = ([e for e in same if (e["info"]["team"] == team) == own] for own in (True, False))
        (n, of), (m, total) = count(mine, alone), count(rest, alone)
        if of < 60 or total < 200:
            return None
        p, q = n / of, m / total
        z = (p - q) / math.sqrt(max(1e-9, q * (1 - q) * (1 / of + 1 / total)))
        if abs(z) < 1.96 or abs(p - q) < 0.04:
            return None
        traded = lambda far: (lambda c: round(1 - c[0] / max(1, c[1]), 3))(count([e for e in self.deaths if alone(e) is far], untraded))
        return {"type": "habit", "more": p > q, "n": n, "of": of, "others": {"n": m, "of": total}, "traded_alone": traded(True), "traded_near": traded(False),
                "marks": [{"x": round(e["x"]), "y": round(e["y"])} for e in mine if e["info"]["map"] == map_name and alone(e)][:60]}
