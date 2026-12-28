"""Buy Radar for the app: replays a match and forecasts each buy before it happens.

For every match the model is trained again on EARLIER matches only, so a
forecast never uses anything that happened after the round it is about.
"""
from collections import defaultdict

from app.operator_profile import profile
from core.buy_radar import FULL_VIEW, LABELS, MATCH_VIEW, TO_LABEL, BuyModel, build_examples, features, match_order

ENOUGH = 4  # earlier matches needed before we forecast


class Radar:
    def __init__(self, store):
        self.store, self.models = store, {}
        rows = [r for r in store.round_rows if r.get("started_at")]
        self.examples = build_examples(rows)
        self.order = match_order(self.examples)
        self.by_game = defaultdict(list)
        for r in rows:
            self.by_game[self.game_key(r)].append(r)

    @staticmethod
    def game_key(r):
        return f"{r['series_id']}|{r['session']}|{r['game_id']}"

    def games(self):
        """Maps we can forecast, newest first."""
        out = []
        ready = set(self.order[ENOUGH:])
        for key, rows in self.by_game.items():
            if rows[0]["series_id"] not in ready:
                continue
            teams = {r["team_id"]: r["team"] for r in rows}
            out.append({"id": key, "map": rows[0]["map"], "started": min(r["started_at"] for r in rows),
                        "teams": [{"id": t, "name": n} for t, n in teams.items()]})
        return {"games": sorted(out, key=lambda g: g["started"], reverse=True), "needed": ENOUGH + 1,
                "matches": len(self.order)}

    def model(self, series_id, names, view):
        if (series_id, view) not in self.models:
            earlier = set(self.order[:self.order.index(series_id)])
            past = [e for e in self.examples if e["row"]["series_id"] in earlier]
            labels = [e["label"] for e in past]
            ok = len(earlier) >= ENOUGH and set(labels) == set(LABELS)
            self.models[(series_id, view)] = (BuyModel().fit(features(past, names), labels) if ok else None, len(earlier))
        return self.models[(series_id, view)]

    def forecast(self, f):
        rows = [r for r in self.by_game.get(f.get("game"), []) if r["team_id"] == f.get("team")]
        if not rows or rows[0]["series_id"] not in self.order:
            return None
        view = "match" if f.get("view") == "match" else "full"
        names = MATCH_VIEW if view == "match" else FULL_VIEW
        model, matches = self.model(rows[0]["series_id"], names, view)
        if model is None:
            return None
        known = {id(e["row"]): e for e in self.examples}
        rounds, us, them = [], 0, 0
        for r in sorted(rows, key=lambda r: int(r["round"])):
            e, guess = known.get(id(r)), None
            if e:
                p = model.predict(features([e], names))[0]
                best = max(range(3), key=lambda i: p[i])
                guess = {"chances": dict(zip(LABELS, (round(x, 3) for x in p))), "pick": LABELS[best],
                         "why": reasons(model, e, names, p, best)}
            rounds.append({"round": int(r["round"]), "side": r["side"], "score": [us, them],
                           "money": int(r["money_start"] or 0), "loadout": int(r["loadout_value"] or 0),
                           "buy": TO_LABEL.get(r["buy_type"], r["buy_type"]), "won": r["won"] == "1", "forecast": guess})
            us, them = us + (r["won"] == "1"), them + (r["won"] != "1")
        return {"map": rows[0]["map"], "rounds": rounds, "learned_from": matches}

    def expect(self, f):
        """What this team did earlier on this map, side and kind of buy."""
        rows = [r for r in self.by_game.get(f.get("game"), []) if r["team_id"] == f.get("team") and r["round"] == f.get("round")]
        if not rows:
            return None
        r = rows[0]
        key = (r["series_id"], r["session"], r["game_id"], r["round"], r["team_id"])
        side = self.store.rounds[key]["side"]
        first = min(x["started_at"] for x in self.store.round_rows if x["series_id"] == r["series_id"] and x.get("started_at"))
        base = {"team": r["team_id"], "map": r["map"], "side": side, "before": first}
        kind = "Traps and placed utility" if side == "defender" else "Smokes"
        buy = f.get("buy") if f.get("buy") in LABELS else ""
        for ask in ({"buy": buy}, {}):  # fall back to every buy when there is no history for this one
            utility = self.store.query(base | ask | {"category": kind})
            if utility["played"]:
                break
        gun = profile(self.store, base | ask)
        return {"rounds": utility["played"], "same_buy": bool(ask.get("buy")), "kind": kind, "spots": utility["spots"],
                "casts": utility["casts"], "spot_radius": utility["spot_radius"], "floor": utility["floor"],
                "operator": {"held": gun["held"], "of": gun["rounds"], "who": gun["players"][0] if gun["players"] else None}}


def reasons(model, e, names, chances, best):
    """The up to three facts that pushed the forecast most towards its answer."""
    z = (features([e], names)[0] - model.mean) / model.scale
    rest = sum(chances) - chances[best] or 1
    push = {}
    for i, name in enumerate(names):
        others = sum(chances[j] * model.weights[i][j] for j in range(3) if j != best) / rest
        push[name] = z[i] * (model.weights[i][best] - others)
    say = {
        "money": f"They have {e.get('money', 0):.1f}k credits between them",
        "kept_gear": f"They kept {e.get('kept_gear', 0):.1f}k of gear from last round" if e.get("kept_gear", 0) >= 3
        else "They kept almost no gear from last round",
        "won_last": "They won the last round" if e["won_last"] else "They lost the last round",
        "loss_streak": f"They have lost {'3 or more' if e['loss_streak'] == 3 else e['loss_streak']} in a row" if e["loss_streak"] > 1 else "",
        "after_pistol": f"They just {'won' if e['won_last'] else 'lost'} the pistol round" if e["after_pistol"] else "",
        "last_of_half": "It's the last round of the half, so saved credits are lost" if e["last_of_half"] else "",
        "overtime": "Overtime gives both teams fresh credits" if e["overtime"] else "",
        "prev_full": "They had a full buy last round" if e["prev_full"] else "",
        "prev_half": "They had a half buy last round" if e["prev_half"] else "",
        "prev_save": "They saved last round" if e["prev_save"] else "",
        "fights_after_loss": f"They usually still buy after a loss ({e['fights_after_loss']:.0%} so far)" if not e["won_last"] and LABELS[best] != "save"
        else f"They buy after a loss only {e['fights_after_loss']:.0%} of the time" if not e["won_last"] else "",
    }
    if e["after_pistol"]:
        say["won_last"] = say["loss_streak"] = ""  # already said by the pistol line
    ranked = sorted(push, key=push.get, reverse=True)
    return [say[n] for n in ranked if push[n] > 0.12 and say.get(n)][:3]
