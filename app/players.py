"""Player profiles: who they are, how they play, and where they stand."""
from collections import Counter, defaultdict

from app.utility import SPOT_RADIUS, at_start, find_spots, number

ROLES = {
    "Duelist": "jett raze phoenix reyna yoru neon iso waylay",
    "Initiator": "sova breach skye kayo fade gekko tejo",
    "Controller": "brimstone omen viper astra harbor clove",
    "Sentinel": "cypher killjoy sage chamber deadlock vyse veto",
}
ROLE_OF = {agent: role for role, names in ROLES.items() for agent in names.split()}


def role(agent):
    return ROLE_OF.get("".join(ch for ch in agent.lower() if ch.isalpha()), "")


class Players:
    def __init__(self, store):
        self.store = store
        self.rounds, self.seen = defaultdict(list), defaultdict(list)  # player id -> round keys / known positions
        self.kills, self.deaths = defaultdict(list), defaultdict(list)
        self.names = {}
        for key, info in store.rounds.items():
            for pid, (name, _, _) in info["guns"].items():
                self.rounds[pid].append(key)
                self.names[pid] = name
        first = {}
        for r in store.kills:
            k = (r["series_id"], r["session"], r["game_id"], r["round"])
            if k not in first or r["occurred_at"] < first[k]["occurred_at"]:
                first[k] = r
        for r in store.kills:
            k = (r["series_id"], r["session"], r["game_id"], r["round"])
            for who, book in (("killer", self.kills), ("victim", self.deaths)):
                info, x, y = store.rounds.get(k + (r[f"{who}_team_id"],)), number(r[f"{who}_x"]), number(r[f"{who}_y"])
                if info is None or x is None or y is None:
                    continue
                other = "victim" if who == "killer" else "killer"
                book[r[f"{who}_id"]].append({
                    "round": k + (r[f"{who}_team_id"],), "info": info, "x": x, "y": y, "seconds": number(r["seconds_into_round"]),
                    "x2": number(r[f"{other}_x"]), "y2": number(r[f"{other}_y"]), "gun": r["weapon"], "first": first[k] is r,
                    "ability": "", "agent": r[f"{who}_agent"], "player": r[who], "pid": r[f"{who}_id"]})
        for book in (self.kills, self.deaths):
            for pid, rows in book.items():
                self.seen[pid] += rows
        for c in store.casts:
            if not at_start(c):
                self.seen[c["player_id"]].append(c)

    def one(self, pid, f):
        """One player's numbers for the rounds that match f (team, map, side)."""
        ok = lambda e: self.store.fits(e["info"], f)
        keys = [k for k in self.rounds[pid] if self.store.fits(self.store.rounds[k], f)]
        if not keys:
            return None
        infos = [self.store.rounds[k] for k in keys]
        kills, deaths = [e for e in self.kills[pid] if ok(e)], [e for e in self.deaths[pid] if ok(e)]
        agents = Counter(i["guns"][pid][1] for i in infos if i["guns"][pid][1])
        first_kills, first_deaths = sum(e["first"] for e in kills), sum(e["first"] for e in deaths)
        sniper = sum("operator" in i["guns"][pid][2] for i in infos)
        n, agent = len(keys), agents.most_common(1)[0][0] if agents else ""
        opening = (first_kills + first_deaths) / n  # two of ten players are in each first fight, so 0.2 is normal
        style = ("Sniper" if sniper / n >= 0.25 else "First into fights" if opening >= 0.27
                 else "Waits for the right moment" if opening <= 0.13 else "Plays a bit of everything")
        abilities = Counter(c["ability"] for c in self.seen[pid] if c["ability"] and ok(c))
        spots = find_spots([e for e in self.seen[pid] if ok(e)], n) if f.get("map") else []
        for s in spots:
            s["where"] = self.store.where(f["map"], s["x"], s["y"])
        return {
            "id": pid, "name": self.names[pid], "team": self.store.team_names[infos[-1]["team"]], "team_id": infos[-1]["team"],
            "agent": agent, "agents": [{"name": a, "rounds": c} for a, c in agents.most_common(3)], "role": role(agent),
            "rounds": n, "won": sum(i["won"] for i in infos), "kills": len(kills), "deaths": len(deaths),
            "first_kills": first_kills, "first_deaths": first_deaths, "sniper": sniper, "style": style,
            "guns": [{"name": g, "kills": c} for g, c in Counter(e["gun"] for e in kills if e["gun"] != "unknown").most_common(3)],
            "abilities": [{"name": a, "uses": c} for a, c in abilities.most_common(3)], "spots": spots}

    def lineup(self, f):
        """The five players with the most rounds for a team on a map."""
        if f.get("team") not in self.store.team_names or f.get("map") not in self.store.ground:
            return None
        ids = Counter(pid for i in self.store.rounds.values() if self.store.fits(i, f) for pid in i["guns"])
        return {"players": [self.one(pid, f) for pid, _ in ids.most_common(5)], "floor": self.store.ground[f["map"]], "spot_radius": SPOT_RADIUS}

    def profile(self, f):
        pid = f.get("player")
        if pid not in self.names:
            return None
        f = {k: f.get(k) for k in ("map", "side", "team")}
        me = self.one(pid, f)
        if me is None:
            return None
        marks = [{"kind": kind, "x": e["x"], "y": e["y"], "round": int(e["round"][3]), "seconds": e["seconds"]}
                 | ({"x2": e["x2"], "y2": e["y2"]} if kind == "kill" else {})
                 for kind, book in (("kill", self.kills), ("death", self.deaths)) for e in book[pid] if self.store.fits(e["info"], f)]
        return me | {"marks": marks}
