"""What should I buy? One clear answer, from what this opponent did in the same situation.

1. Find earlier rounds where the opponent was in the same spot: same last result,
   same last buy, or the round after the pistol.
2. Turn what they bought then into chances for this round.
3. Pick a buy the player can afford, using how often each buy beat each other buy.
"""
from collections import Counter, defaultdict

LABELS = ("save", "half", "full")
TIER = {"eco": "save", "light": "save", "half": "half", "full": "full", "pistol": "pistol"}
# Prices checked for patch 13.11 (December 2026)
PRICES = {
    "classic": 0, "shorty": 300, "frenzy": 450, "ghost": 500, "bandit": 600, "sheriff": 800, "stinger": 1100,
    "spectre": 1600, "bucky": 850, "judge": 1850, "bulldog": 2050, "guardian": 2250, "phantom": 2900, "vandal": 2900,
    "warden": 2900, "marshal": 950, "outlaw": 2400, "operator": 4700, "ares": 1600, "odin": 3200,
}
RANGE = {"pistol": (0, 800), "save": (0, 800), "half": (850, 2899), "full": (2900, 3200)}  # gun prices that suit each buy
USUAL = {"pistol": ["ghost", "classic"], "save": ["ghost", "classic"], "half": ["spectre", "marshal", "bucky"], "full": ["vandal", "phantom"]}
LIGHT, HEAVY = 400, 1000
RIFLE = 2900
FEW = 8  # below this, other teams' rounds carry most of the weight


class Advisor:
    def __init__(self, store, examples):
        self.examples = examples
        self.wins = defaultdict(lambda: [0, 0])  # (our buy, their buy) -> won, played
        self.guns = defaultdict(Counter)         # our buy -> guns professionals carried
        sides = defaultdict(list)
        for key, info in store.rounds.items():
            tier = TIER.get(info["buy"])
            if tier:
                sides[key[:4]].append((tier, info["won"]))
                for _, _, guns in info["guns"].values():
                    self.guns[tier].update(g for g in guns if g in PRICES)
        for pair in sides.values():
            if len(pair) == 2:
                for (mine, won), (theirs, _) in (pair, pair[::-1]):
                    self.wins[(mine, theirs)][0] += won
                    self.wins[(mine, theirs)][1] += 1

    def similar(self, f, number):
        """Earlier rounds with an opponent in the same situation."""
        they_won = f.get("last") == "lost"
        def same(e):
            if number >= 25 or e["overtime"]:
                return number >= 25 and e["overtime"]
            if number in (2, 14) or e["after_pistol"]:
                return number in (2, 14) and e["after_pistol"] and bool(e["won_last"]) == they_won
            return bool(e["won_last"]) == they_won and e.get(f"prev_{f.get('their_last')}") == 1
        return [e for e in self.examples if same(e)]

    def expect(self, f, number):
        rows = self.similar(f, number)
        team = [e for e in rows if e["row"]["team_id"] == f.get("team")]
        everyone, own = Counter(e["label"] for e in rows), Counter(e["label"] for e in team)
        base = {k: (everyone[k] + 1) / (len(rows) + 3) for k in LABELS}
        chances = {k: (own[k] + FEW * base[k]) / (len(team) + FEW) for k in LABELS}
        return {"chances": {k: round(v, 3) for k, v in chances.items()}, "pick": max(LABELS, key=chances.get),
                "team": {"n": dict(own), "of": len(team)}, "all": {"n": dict(everyone), "of": len(rows)}}

    def win_chance(self, mine, chances):
        def rate(theirs):
            won, played = self.wins[(mine, theirs)]
            return (won + 5) / (played + 10)
        return sum(p * rate(k) for k, p in chances.items())

    def gun(self, tier, budget):
        low, high = RANGE[tier]
        fits = [g for g, _ in self.guns[tier].most_common() if low <= PRICES[g] <= min(high, budget)]
        fits += [g for g in USUAL[tier] if g not in fits and PRICES[g] <= budget]
        return fits[:3] or ["classic"]

    def advise(self, f):
        try:
            number, credits = int(f.get("round", "")), int(f.get("credits", ""))
        except ValueError:
            return None
        if not (1 <= number <= 60 and 0 <= credits <= 9000):
            return None
        if number in (1, 13):
            return self.answer("pistol", credits, credits, None, ["Everyone starts this round with 800 credits, so nobody can buy much."])

        they = self.expect(f, number)
        losses = min(max(int(f["streak"]) if f.get("streak", "").isdigit() else 0, 0), 3) if f.get("last") == "lost" else 0
        if_lost = (1900, 2400, 2900)[min(losses, 2)]  # credits everyone gets if this round is lost too
        next_round, last_chance = credits + if_lost, number in (12, 24) or number >= 25
        force = self.win_chance("half", they["chances"])
        budget = credits
        if credits >= RIFLE + LIGHT:
            tier, why = "full", ["You can afford a rifle and shields, so use them."]
        elif last_chance:
            tier = "half" if credits >= 1300 else "save"
            budget, why = credits, ["Credits reset after this round, so spend everything you have."]
        elif credits >= 1300 and (force >= 0.4 or next_round < RIFLE + LIGHT):
            tier = "half"
            why = [f"A half buy wins about {round(force * 100)}% of rounds against what they'll likely have."] if force >= 0.4 else [
                "Even if you save, you won't have enough for a rifle and shields next round."]
        else:
            tier = "save"
            budget = max(0, min(credits, next_round - RIFLE - HEAVY))
            why = [f"Save now and you'll have at least {next_round - budget:,} next round, enough for a rifle and full shields."] if (
                next_round - budget >= RIFLE + HEAVY) else [f"You can't afford a useful gun yet. You'll have at least {next_round - budget:,} next round."]
        return self.answer(tier, credits, budget, they, why)

    def answer(self, tier, credits, budget, they, why):
        shield = 0
        if tier == "full":
            shield = HEAVY if budget >= RIFLE + HEAVY else LIGHT
        elif tier == "half":
            shield = LIGHT if budget >= 850 + LIGHT else 0
        guns = self.gun(tier, budget - shield)
        if tier in ("pistol", "save") and budget - PRICES[guns[0]] >= LIGHT and budget >= 900:
            shield = LIGHT
        if tier == "half" and budget - PRICES[guns[0]] >= HEAVY:
            shield = HEAVY
        spent = PRICES[guns[0]] + shield
        if tier == "full" and credits >= PRICES["operator"] + HEAVY:
            guns = guns[:2] + ["operator"]
        won, played = self.wins[(tier, they["pick"])] if they else (0, 0)
        return {"buy": tier, "gun": {"name": guns[0], "price": PRICES[guns[0]]},
                "or": [{"name": g, "price": PRICES[g]} for g in guns[1:]],
                "shield": {"name": {0: "none", LIGHT: "light", HEAVY: "heavy"}[shield], "price": shield},
                "abilities": max(0, budget - spent), "keep": credits - budget, "they": they, "why": why,
                "record": {"won": won, "of": played}}
