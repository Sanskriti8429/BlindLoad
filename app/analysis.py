"""Explains a professional match: every fight, every round and the match as a whole.

What happened comes from the match data: each hit with its damage and body part, the health left,
the abilities a player still had, and where everybody was. What it cost and what could have been
done come from the coach's models and from counting what won fights in all loaded matches.
Shots that missed are not in the data, so nothing here is called accuracy in that sense.
"""
import math
import threading
from collections import Counter, defaultdict

from app.coach import CLOSE, HANDS, MISTAKES, SETUP, TRADE
from app.match import GUNS, best, merged
from app.utility import CATEGORIES, category, number

FIGHT = 6     # seconds before a kill that can belong to the same fight
PAUSE = 3     # seconds without a hit that end a fight
BANDS = (10, 20, 30)  # metres: close, medium, long and very long range
SAMPLE = 50   # fights needed before a number about a gun is shown
LOUD = {"Flashes": "flash", "Smokes": "smoke", "Recon": "recon ability"}  # what can go in before a player does


def title(text):
    text = text.replace("-", " ").replace("_", " ")
    return text[:1].upper() + text[1:]


def listed(names):
    names = [title(n) for n in names]
    return names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1] if names else ""


def band(metres):
    return sum(metres >= b for b in BANDS)


def seconds(t):
    return f"{t:.1f} seconds"


def pct(p):
    return f"{round(100 * p)}%"


class Analyst:
    def __init__(self, store, matches, coach):
        self.store, self.matches, self.coach = store, matches, coach
        self.lock, self.ready, self.done = threading.Lock(), False, {}

    def prepare(self):
        """Needs the coach, and counts once which gun wins at which range and where bullets land."""
        with self.lock:
            if self.ready:
                return self.ok
            self.ok = self.coach.train()
            self.deaths, self.guns, parts = {}, defaultdict(lambda: [0, 0]), Counter()
            for e in self.coach.deaths:
                short = e["round"][:4]
                self.deaths[(*short, e["victim"])] = e
                mine = self.gun_of(short, e["info"], e["victim"], e["t"])
                if mine and mine != e["gun"]:
                    b = band(e["metres"])
                    self.guns[(e["gun"], mine, b)][0] += 1
                    self.guns[(e["gun"], mine, b)][1] += 1
                    self.guns[(mine, e["gun"], b)][1] += 1
            for rows in self.store.hits.values():
                parts.update(h["part"] for h in rows if h["source"] in GUNS)
            self.head = parts["head"] / max(1, parts["head"] + parts["body"] + parts["leg"])
            self.ready = True
            return self.ok

    def gun_of(self, short, info, pid, t):
        """The gun somebody last hit with this round, or else the main one they started with."""
        for h in reversed(self.store.hits.get(short, [])):
            if h["by"] == pid and h["t"] <= t + 0.05 and h["source"] in GUNS:
                return h["source"]
        return best(info["guns"][pid][2]) if pid in info["guns"] else ""

    def share(self, gun, other, metres):
        """How often one gun beat the other at this range, in all loaded matches."""
        won, of = self.guns.get((gun, other, band(metres)), (0, 0))
        return {"won": round(won / of, 3), "of": of} if of >= SAMPLE else None

    # ---- one round
    def round(self, gid, n):
        if (gid, n) in self.done:
            return self.done[(gid, n)]
        shown = self.matches.round(gid, n)
        if shown is None:
            return None
        keys = self.matches.games[gid][n]
        ok, short = self.prepare(), keys[0][:4]
        infos = [self.store.rounds[k] for k in keys]
        team = {p: i for i, info in enumerate(infos) for p in info["guns"]}
        name = {p: g[0] for info in infos for p, g in info["guns"].items()}
        hits = sorted(self.store.hits.get(short, []), key=lambda h: h["t"])
        casts = sorted((c for c in self.store.casts_by_round[short] if c["seconds"] is not None), key=lambda c: c["seconds"])
        rows = sorted((r for r in self.matches.kills[short] if number(r["seconds_into_round"]) is not None), key=lambda r: number(r["seconds_into_round"]))
        plant = min((e["t"] for e in self.store.moments.get(short, []) if e["kind"] == "plant"), default=None)
        alive, dead, fights = [5, 5], set(), []
        line = [{"t": 0, "p": self.chance(5, 5, infos[0]["side"], False, ok), "what": ""}]
        planted = False

        def put(t, what, i=None):
            line.append({"t": round(t, 2), "p": self.chance(alive[0], alive[1], infos[0]["side"], planted, ok), "what": what} | ({} if i is None else {"kill": i}))
        for r in rows:
            t, a, v = number(r["seconds_into_round"]), r["killer_id"], r["victim_id"]
            if plant is not None and not planted and t > plant:
                planted = True
                put(plant, "plant")
            if v in dead or v not in team:
                continue
            fight = self.fight(short, infos, team, name, r, t, hits, casts, rows, alive, planted, ok) if a in team else None
            dead.add(v)
            alive[team[v]] -= 1
            shown_at = next((i for i, k in enumerate(shown["kills"]) if k["victim"] == v and abs(k["t"] - t) < 0.01), None)
            put(t, "kill", shown_at)
            if fight:
                fight["i"] = shown_at
                fight["swing"] = round(abs(line[-1]["p"] - line[-2]["p"]), 3) if ok else None
                fights.append(fight)
        if plant is not None and not planted:
            planted = True
            put(plant, "plant")
        won = next((i for i, info in enumerate(infos) if info["won"]), None)
        answer = {"ready": ok, "hits": self.store.has_hits, "teams": [{"id": i["team"], "name": self.store.team_names[i["team"]], "side": i["side"], "buy": i["buy"], "value": i["value"], "won": i["won"]} for i in infos],
                  "line": line if ok else [], "fights": fights, "winner": won, "how": infos[won]["win_type"] if won is not None else "",
                  "players": [self.card(short, i, p, rows, hits, casts) for i in infos for p in i["guns"]],
                  "casts": self.effects(short, team, name, hits, casts, rows), "before": self.placed(short, name),
                  "head": round(self.head, 3)}
        answer["story"] = self.story(answer, infos, plant, casts, rows, team, name)
        if len(self.done) > 200:
            self.done.clear()
        self.done[(gid, n)] = answer
        return answer

    def chance(self, us, them, side, post, ok):
        return round(self.coach.win(us, them, side, post), 3) if ok else None

    def fight(self, short, infos, team, name, r, t, hits, casts, rows, alive, planted, ok):
        """One kill, from the first hit to what the victim's side could have done."""
        a, v, mine = r["killer_id"], r["victim_id"], team[r["victim_id"]]
        gun, info = r["weapon"], infos[mine]
        around = [h for h in hits if t - FIGHT <= h["t"] <= t + 0.05 and (h["on"] == v or h["by"] == v and h["on"] == a)]
        while len(around) > 1 and any(q["t"] - p["t"] > PAUSE for p, q in zip(around, around[1:])):
            around = around[max(i for i, (p, q) in enumerate(zip(around, around[1:]), 1) if q["t"] - p["t"] > PAUSE):]
        on, back = [h for h in around if h["on"] == v and h["by"] == a], [h for h in around if h["by"] == v]
        earlier = [h for h in hits if h["on"] == v and around and h["t"] < around[0]["t"]]
        helped = sorted({h["by"] for h in around if h["on"] == v and h["by"] != a and team.get(h["by"]) != mine})
        last = next((h["health"] for h in reversed(hits) if h["on"] == a and h["t"] <= t + 0.05), 100)
        begin = around[0]["t"] if around else t
        kit = info["kit"].get(v)
        used = [c for c in casts if c["player_id"] == v and c["seconds"] <= t]
        before = [c for c in casts if c["player_id"] == a and 0 <= t - c["seconds"] <= SETUP]
        spot = [number(r[c]) for c in ("killer_x", "killer_y", "victim_x", "victim_y")]
        metres = None if None in spot else math.dist(spot[:2], spot[2:]) / 100
        e = self.deaths.get((*short, v)) if ok else None
        if e and abs(e["t"] - t) > 0.05:
            e = None
        avenged = next((q for q in rows if q["victim_id"] == a and 0 <= number(q["seconds_into_round"]) - t <= TRADE and team.get(q["killer_id"]) == mine), None)
        answers = next((q for q in rows if q["killer_id"] == v and team.get(q["victim_id"]) == 1 - mine and 0 <= t - number(q["seconds_into_round"]) <= TRADE), None)
        theirs = self.gun_of(short, info, v, t)
        out = {"t": t, "killer": a, "victim": v, "gun": gun, "victim_gun": theirs, "metres": None if metres is None else round(metres),
               "hits": [{k: h[k] for k in ("t", "by", "on", "source", "part", "damage", "health")} for h in merged(around)],
               "first": around[0]["by"] if around else None, "took": round(t - on[0]["t"], 2) if on else None,
               "dealt": sum(h["damage"] for h in on), "back": sum(h["damage"] for h in back), "left_health": last,
               "entry": earlier[-1]["health"] if earlier else 100, "helped": helped, "armor": kit[0] if kit else None,
               "left": sorted(kit[2]) if kit else None, "used": len(used), "before": [c["ability"] for c in before][-2:],
               "traded": {"by": avenged["killer_id"], "after": round(number(avenged["seconds_into_round"]) - t, 1)} if avenged else None,
               "trade": {"for": answers["victim_id"], "after": round(t - number(answers["seconds_into_round"]), 1)} if answers else None,
               "numbers": [alive[mine], alive[1 - mine]], "side": info["side"], "post": planted,
               "duel": self.share(theirs, gun, metres) if ok and metres is not None else None}
        out["coach"] = None
        if e:
            c = self.coach.explain(e)
            out["coach"] = {k: c.get(k) for k in ("before", "after", "mate", "trade", "trade_close", "gain")}
        out["could"] = self.could(out, e, name, used, casts, team, mine, helped)
        out["worked"] = self.worked(out, name, on, before)
        return out

    def could(self, f, e, name, used, casts, team, mine, helped):
        """What the victim's side could have done, the most useful first. Sentences for the page."""
        v, out = name[f["victim"]], []
        left, c = f["left"] or [], f["coach"]
        wrong = {k for k, test in MISTAKES.items() if e and test(e)}
        if "stayed" in wrong:
            out.append((6, "Move after a kill", f"{v} had a kill {seconds(e['after'])} earlier and fought again from the same spot. Pros win only 35% of those fights."))
        if len(helped) >= 1:
            out.append((5.5, "Fight one enemy at a time", f"{v} was hit by {len(helped) + 1} enemies in this fight. A spot that only one of them can see gives a fair duel."))
        elif "crowded" in wrong:
            out.append((4, "Fall back when outnumbered", f"More enemies than teammates were within 20 metres of {v}. Falling back makes them come one at a time."))
        if f["entry"] < 65:
            out.append((5, "Don't take the next fight hurt", f"{v} went into this fight with {round(f['entry'])} health. Hold an angle behind a teammate instead."))
        if "casting" in wrong and used:
            out.append((5, "Ability first, then the fight", f"{v} had used {title(used[-1]['ability'])} {seconds(e['cast'])} earlier, so the gun may not have been ready. Pros win 40% of fights within 2 seconds of an ability."))
        if f["duel"] and f["duel"]["won"] < 0.42:
            other = max(((s["won"], words) for m, words in ((5, "within 10 metres"), (15, "between 10 and 20 metres"), (25, "between 20 and 30 metres"), (35, "beyond 30 metres"))
                         if band(m) != band(f["metres"]) and (s := self.share(f["victim_gun"], f["gun"], m))), default=(0, ""))
            better = f" {other[1][:1].upper() + other[1][1:]} it wins {pct(other[0])}." if other[0] > f["duel"]["won"] + 0.06 else ""
            out.append((4.5, "Fight at a better range" if better else "Avoid this duel with this gun", f"At this range the {title(f['victim_gun'])} beats the {title(f['gun'])} in only {pct(f['duel']['won'])} of fights.{better}"))
        if c and c["mate"] is not None and "alone" in wrong:
            lead = f" The team was ahead {f['numbers'][0]} to {f['numbers'][1]}, so there was no need to go alone." if "ahead" in wrong else ""
            out.append((4.8 if lead else 3.6 + 10 * (c["gain"] or 0), "Keep a teammate close", f"The nearest teammate was {c['mate']} metres away, so an answer was only {pct(c['trade'])} likely. Within {CLOSE} metres it's {pct(c['trade_close'])}.{lead}"))
        elif c and c["mate"] is not None and not f["traded"] and c["mate"] <= 15:
            out.append((3.5, "Answer for each other", f"A teammate was {c['mate']} metres away, but nobody answered within {TRADE} seconds. Agree who looks at the same angle."))
        ready = [(LOUD[category(a)], a) for a in left if category(a) in LOUD]
        recent = [x for x in casts if team.get(x["player_id"]) == mine and 0 <= f["t"] - x["seconds"] <= 4]
        if f["used"] == 0 and left:
            out.append((3.8, "Use an ability first", f"{v} died without using any ability, with {listed(left)} still ready."))
        elif ready and not recent:
            kind, a = ready[0]
            out.append((3.2, f"Use the {kind} first", f"{v} still had {title(a)}, and nobody on the team had used an ability in the 4 seconds before."))
        elif f["numbers"] == [5, 5] and f["side"] == "attacker" and not recent:
            out.append((3.3, "Let an ability go in first", "This was the first death of the round, and nobody on the team had used an ability in the 4 seconds before."))
        bullets = [h for h in f["hits"] if h["by"] == f["victim"] and h["source"] in GUNS]
        if len(bullets) >= 2 and not any(h["part"] == "head" for h in bullets) and f["left_health"] > 0:
            out.append((3.4, "Aim higher", f"{v} hit {name[f['killer']]} {len(bullets)} times for {sum(h['damage'] for h in bullets)} damage, but never in the head."))
        if f["hits"] and not f["back"] and f["took"] is not None and f["took"] <= 0.25:
            out.append((1.5, "Pick a better spot", f"There were only {seconds(f['took'])} between the first hit and the death." if f["took"] >= 0.05 else f"The first hit killed {v}. The position decided this, not the aim."))
        out.sort(key=lambda row: -row[0])
        return [{"what": what, "why": why} for _, what, why in out[:3]]

    def worked(self, f, name, on, before):
        out, k = [], name[f["killer"]]
        bullets = [h for h in on if h["source"] in GUNS]
        if f["trade"]:
            out.append(f"Answered for {name.get(f['trade']['for'], 'a teammate')} after {seconds(f['trade']['after'])}")
        if before:
            out.append(f"Used {title(before[-1]['ability'])} {seconds(f['t'] - before[-1]['seconds'])} before")
        if f["first"] == f["killer"] and f["back"] == 0 and bullets:
            out.append("Never got hit back")
        elif f["first"] == f["killer"] and bullets:
            out.append("Hit first")
        elif f["first"] == f["victim"]:
            out.append("Won although the enemy hit first")
        if any(h["part"] == "head" for h in bullets):
            out.append("Hit the head")
        if f["helped"]:
            out.append(f"Shared the fight with {', '.join(name[p] for p in f['helped'] if p in name)}")
        if f["duel"] and f["duel"]["won"] <= 0.45:
            out.append(f"Better gun for this range: {title(f['gun'])} beats {title(f['victim_gun'])} in {pct(1 - f['duel']['won'])} of fights")
        return out[:4]

    def card(self, short, info, pid, rows, hits, casts):
        """What one player did in this round."""
        player, agent, guns = info["guns"][pid]
        mine = [h for h in hits if h["by"] == pid and h["source"] in GUNS]
        kit = info["kit"].get(pid)
        return {"id": pid, "name": player, "agent": agent, "team": info["team"], "gun": best(guns), "armor": kit[0] if kit else None,
                "kills": sum(r["killer_id"] == pid and r["victim_team_id"] != r["killer_team_id"] for r in rows),
                "died": next((number(r["seconds_into_round"]) for r in rows if r["victim_id"] == pid), None),
                "damage": sum(h["damage"] for h in hits if h["by"] == pid), "parts": [sum(h["part"] == p for h in mine) for p in ("head", "body", "leg")],
                "used": sum(c["player_id"] == pid for c in casts), "left": kit[2] if kit else None}

    def effects(self, short, team, name, hits, casts, rows):
        """Every ability of the round with what followed it, as far as the data shows."""
        out = []
        for i, c in enumerate(casts):
            pid, t = c["player_id"], c["seconds"]
            later = next((q["seconds"] for q in casts[i + 1:] if q["player_id"] == pid and q["ability"] == c["ability"]), 1e9)
            hurt = [h for h in hits if h["by"] == pid and h["source"] == c["ability"] and t - 0.05 <= h["t"] < min(later, t + 40)]
            kill = next((r for r in rows if r["killer_id"] == pid and 0 <= number(r["seconds_into_round"]) - t <= SETUP), None)
            out.append({"t": t, "player": pid, "ability": c["ability"], "kind": category(c["ability"]), "damage": sum(h["damage"] for h in hurt),
                        "hurt": sorted({name.get(h["on"], "") for h in hurt}),
                        "kill": {"victim": kill["victim_id"], "after": round(number(kill["seconds_into_round"]) - t, 1)} if kill else None})
        return out

    def placed(self, short, name):
        """Abilities used in the buy phase, such as traps and smokes set up early."""
        found = defaultdict(Counter)
        for c in self.store.casts_by_round[short]:
            if c["seconds"] is None and category(c["ability"]) in CATEGORIES:
                found[c["player_id"]][c["ability"]] += 1
        return [{"player": p, "abilities": dict(n)} for p, n in found.items() if p in name]

    def story(self, a, infos, plant, casts, rows, team, name):
        """The round in a few facts: how it began, when it turned, and what the losers could change."""
        fights, won = a["fights"], a["winner"]
        out = {"opening": None, "turn": None, "peak": None, "trades": [0, 0], "abilities": [0, 0], "early": [0, 0], "left": [0, 0], "fixes": [], "plant": plant}
        first = fights[0]["t"] if fights else 1e9
        for c in casts:
            if c["player_id"] in team:
                out["abilities"][team[c["player_id"]]] += 1
                out["early"][team[c["player_id"]]] += c["seconds"] <= first
        for p in a["players"]:
            out["left"][team[p["id"]]] += sum((p["left"] or {}).values())
        for f in fights:
            out["trades"][team[f["killer"]]] += f["trade"] is not None
        if fights:
            out["opening"] = {"team": team[fights[0]["killer"]], "killer": fights[0]["killer"], "victim": fights[0]["victim"], "t": fights[0]["t"]}
        if won is None or not a["ready"]:
            return out
        for p, q in zip(a["line"], a["line"][1:]):
            gain = (q["p"] - p["p"]) * (1 if won == 0 else -1)
            if gain > 0.04 and (out["turn"] is None or gain > out["turn"]["gain"]):
                out["turn"] = {"t": q["t"], "what": q["what"], "kill": q.get("kill"), "gain": round(gain, 3), "from": p["p"] if won == 0 else round(1 - p["p"], 3), "to": q["p"] if won == 0 else round(1 - q["p"], 3)}
        top = max(a["line"], key=lambda q: (1 - q["p"]) if won == 0 else q["p"])
        out["peak"] = {"t": top["t"], "p": round(1 - top["p"] if won == 0 else top["p"], 3)}  # the best chance the losers had
        lost = [f for f in fights if team[f["victim"]] != won and f["could"] and f["swing"]]
        seen = set()
        for f in sorted(lost, key=lambda f: -f["swing"]):
            fix = next((c for c in f["could"] if c["what"] not in seen), None)
            if fix and len(out["fixes"]) < 3:
                seen.add(fix["what"])
                out["fixes"].append({"i": f["i"], "t": f["t"], "cost": f["swing"]} | fix)
        return out

    # ---- the whole match
    def match(self, gid):
        if gid not in self.matches.games:
            return None
        if gid in self.done:
            return self.done[gid]
        ok, rounds = self.prepare(), self.matches.games[gid]
        ids = [self.store.rounds[k]["team"] for k in next(iter(rounds.values()))]
        people, teams, strip = {}, {t: Counter() for t in ids}, []
        for n in sorted(rounds):
            a = self.round(gid, n)
            order = [t["id"] for t in a["teams"]]
            killed = {f["victim"]: f for f in a["fights"]}
            for p in a["players"]:
                row = people.setdefault(p["id"], {"id": p["id"], "name": p["name"], "agent": p["agent"], "team": p["team"], "parts": [0, 0, 0]} | dict.fromkeys(
                    ("rounds", "kills", "deaths", "damage", "used", "left", "first", "first_died", "traded", "trades", "value", "lost"), 0))
                row["rounds"] += 1
                row["deaths"] += p["died"] is not None
                row["left"] += sum((p["left"] or {}).values())
                for k in ("kills", "damage", "used"):
                    row[k] += p[k]
                row["parts"] = [x + y for x, y in zip(row["parts"], p["parts"])]
            for i, f in enumerate(a["fights"]):
                k, v = people[f["killer"]], people[f["victim"]]
                k["first"] += i == 0
                v["first_died"] += i == 0
                k["trades"] += f["trade"] is not None
                v["traded"] += f["traded"] is not None
                k["value"] += f["swing"] or 0
                v["lost"] += f["swing"] or 0
                teams[v["team"]]["deaths"] += 1
                teams[v["team"]]["answered"] += f["traded"] is not None
            if a["winner"] is not None:
                winner = order[a["winner"]]
                loser = order[1 - a["winner"]]
                if a["story"]["opening"]:
                    opened = order[a["story"]["opening"]["team"]]
                    teams[opened]["opened"] += 1
                    teams[opened]["opened_won"] += opened == winner
                if a["story"]["plant"] is not None:
                    side = next(t["id"] for t in a["teams"] if t["side"] == "attacker")
                    teams[side]["plants"] += 1
                    teams[side]["plants_won"] += side == winner
                peak = a["story"]["peak"]
                strip.append({"round": n, "winner": winner, "loser": loser, "peak": peak["p"] if peak else None, "buy": [t["buy"] for t in a["teams"]]})
            for t, left, used in zip(order, a["story"]["left"], a["story"]["abilities"]):
                teams[t]["left"] += left
                teams[t]["used"] += used
                teams[t]["rounds"] += 1
        work = {}
        if ok:
            for t in ids:
                mine = [dict(e, kind="death", head=False) for (*short, _), e in self.deaths.items() if "|".join(short[:3]) == gid and e["info"]["team"] == t]
                r = self.coach.review(mine) if mine else None
                work[t] = {"habits": [{k: h[k] for k in ("name", "n", "of", "usual", "clear")} for h in r["habits"]], "good": [{k: h[k] for k in ("name", "n", "of", "usual")} for h in r["good"]]} if r else {"habits": [], "good": []}
        rows = sorted(people.values(), key=lambda p: (ids.index(p["team"]), -p["kills"]))
        for p in rows:
            p["value"], p["lost"] = round(p["value"], 3), round(p["lost"], 3)
        out = {"ready": ok, "hits": self.store.has_hits, "head": round(self.head, 3), "players": rows,
               "teams": [{"id": t, "name": self.store.team_names[t]} | {k: teams[t][k] for k in ("rounds", "deaths", "answered", "opened", "opened_won", "plants", "plants_won", "left", "used")} for t in ids],
               "work": work, "slipped": sorted((r for r in strip if (r["peak"] or 0) >= 0.7), key=lambda r: -r["peak"])[:4]}
        self.done[gid] = out
        return out

