"""Invented sample data, so anyone can try BlindLoad without the licensed dataset.

Every team, player, map and number here is made up.
"""
import csv
import math
import random
from pathlib import Path

GUNS = ["vandal", "phantom", "vandal", "vandal", "phantom"]
TEAMS = {"n": ("Northwind", ["Pike", "Moss", "Juno", "Rook", "Vale"]),
         "h": ("Harbor Five", ["Sable", "Finch", "Onyx", "Wren", "Tarn"])}
AGENTS = [("jett", ["tailwind", "cloudburst", "updraft"]), ("omen", ["dark-cover", "paranoia"]),
          ("cypher", ["trapwire", "trapwire", "cyber-cage", "spycam"]), ("sova", ["recon-bolt", "owl-drone", "shock-bolt"]),
          ("killjoy", ["alarmbot", "turret", "nanoswarm"])]
# Rooms and corridors in metres: x, y, width, height
MAPS = {
    "sample ridge": [(58, 4, 22, 20), (62, 24, 9, 16), (56, 38, 24, 22), (48, 44, 9, 8), (30, 40, 19, 15),
                     (66, 60, 8, 22), (56, 80, 20, 14), (40, 84, 17, 8), (24, 76, 18, 20), (8, 78, 17, 9),
                     (4, 34, 10, 46), (12, 40, 19, 7), (4, 16, 12, 19), (14, 18, 30, 8), (38, 8, 21, 8), (34, 54, 8, 24)],
    "sample quay": [(60, 40, 18, 24), (64, 18, 10, 23), (46, 10, 28, 12), (50, 62, 24, 10), (44, 60, 10, 26),
                    (28, 74, 20, 16), (28, 30, 22, 26), (50, 44, 11, 8), (34, 55, 8, 20), (10, 80, 19, 7),
                    (4, 38, 12, 48), (15, 40, 14, 7), (14, 10, 33, 8), (6, 10, 10, 29)],
}
HABITS = {  # team, map, agent -> favourite spot in metres, and how often it is used
    ("n", "sample ridge", "cypher"): ((60, 52), .72), ("n", "sample ridge", "killjoy"): ((60, 88), .55),
    ("n", "sample ridge", "omen"): ((33, 45), .45), ("n", "sample ridge", "jett"): ((41, 47), .5),
    ("h", "sample ridge", "cypher"): ((69, 73), .5), ("h", "sample ridge", "sova"): ((62, 45), .6),
    ("n", "sample quay", "cypher"): ((55, 66), .6), ("n", "sample quay", "jett"): ((36, 41), .55),
    ("h", "sample quay", "killjoy"): ((68, 30), .65), ("h", "sample quay", "omen"): ((36, 82), .5),
}


def write_demo(folder, matches=8, seed=11):
    rng = random.Random(seed)
    out = {"rounds": [], "kills": [], "abilities": [], "loadouts": [], "map_floor": []}

    def anywhere(rooms, side):
        rooms = [r for r in rooms if (r[0] >= 28) == (side == "defender")] or rooms
        x, y, w, h = rng.choices(rooms, [r[2] * r[3] for r in rooms])[0]
        return (x + 1 + rng.random() * (w - 2)) * 100, (y + 1 + rng.random() * (h - 2)) * 100

    def place(team, name, agent, side):
        spot, share = HABITS.get((team, name, agent), ((0, 0), 0))
        if side == "defender" and rng.random() < share:
            return spot[0] * 100 + rng.gauss(0, 130), spot[1] * 100 + rng.gauss(0, 130)
        return anywhere(MAPS[name], side)

    for m in range(matches):
        name = list(MAPS)[m % 2]
        for n in range(1, 23):
            base = {"series_id": f"demo{m}", "session": 1, "game_id": f"g{m}", "map": name, "round": n, "patch": "sample"}
            winner, alive = rng.choice("nh"), {}
            for team, (label, players) in TEAMS.items():
                side = "defender" if (n < 13) == (team == "n") else "attacker"
                buy = "pistol" if n in (1, 13) else rng.choices(["eco", "light", "half", "full"], [1, 1, 3, 7])[0]
                out["rounds"].append(base | {"team_id": team, "team": label, "side": side, "buy_type": buy,
                                             "loadout_start": 0, "won": int(team == winner)})
                sniper = (0 if rng.random() < .9 else 3) if buy == "full" and rng.random() < (.75 if team == "n" else .4) else None
                for i, player in enumerate(players):
                    agent, abilities = AGENTS[i]
                    who = {"player_id": f"{team}{i}", "player": player, "team_id": team, "side": side, "agent": agent}
                    gun = "operator" if i == sniper else GUNS[i] if buy in ("half", "full") else "ghost"
                    out["loadouts"].append(base | who | {"weapons": gun})
                    alive[f"{team}{i}"] = who | {"gun": gun}
                    for ability in abilities:
                        if rng.random() < .25:
                            continue
                        x, y = place(team, name, agent, side)
                        setup = side == "defender" and agent in ("cypher", "killjoy") and rng.random() < .8
                        angle = math.pi + rng.gauss(0, .7) if side == "defender" else rng.gauss(0, .7)
                        out["abilities"].append(base | who | {
                            "ability": ability, "x": x, "y": y, "aim_x": math.cos(angle), "aim_y": math.sin(angle), "aim_z": 0,
                            "seconds_into_round": "" if setup else round(min(98, rng.gammavariate(2, 14)), 1)})
            for step in range(rng.randint(4, 8)):
                sides = {t: [p for p in alive.values() if p["team_id"] == t] for t in "nh"}
                if not all(sides.values()):
                    break
                a = rng.choice("nh")
                pool = sides[a]
                killer = rng.choices(pool, [3 if p["gun"] == "operator" else 1 for p in pool])[0]
                victim = rng.choice(sides["h" if a == "n" else "n"])
                kx, ky = place(a, name, killer["agent"], killer["side"])
                near = sorted((anywhere(MAPS[name], victim["side"]) for _ in range(6)), key=lambda p: math.hypot(p[0] - kx, p[1] - ky))
                t = 8 + step * 11 + rng.random() * 8
                out["kills"].append(base | {
                    "occurred_at": f"{t:05.1f}", "seconds_into_round": round(t, 1), "weapon": killer["gun"],
                    "killer_id": killer["player_id"], "killer": killer["player"], "killer_team_id": a, "killer_agent": killer["agent"],
                    "killer_x": kx, "killer_y": ky, "victim_id": victim["player_id"], "victim": victim["player"],
                    "victim_team_id": victim["team_id"], "victim_agent": victim["agent"], "victim_x": near[0][0], "victim_y": near[0][1]})
                del alive[victim["player_id"]]
    for name, rooms in MAPS.items():
        cells = {(i, j) for x, y, w, h in rooms for i in range(x, x + w) for j in range(y, y + h)}
        out["map_floor"] += [{"map": name, "x": i, "y": j, "count": 1} for i, j in sorted(cells)]
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    for name, rows in out.items():
        with open(folder / f"{name}.csv", "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, list(dict.fromkeys(k for r in rows for k in r)), restval="")
            w.writeheader()
            w.writerows(rows)
    return folder
