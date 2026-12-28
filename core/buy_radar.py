"""BlindLoad Buy Radar: predicts a team's next buy (save, half or full).

Learns from the older matches in data/processed/rounds.csv and is tested on the
newest ones, which it has never seen. It is compared with simple rules, because
a model that cannot beat a simple rule is not worth using.

Usage:
    python core/buy_radar.py             # train and test
    python core/buy_radar.py --show 5    # also show example predictions

Two versions are tested:
    match view  only what anyone watching knows (score, last result, last buy)
    full view   also the team's exact money and the gear it kept

Pistol rounds are skipped: everyone has the same money.
"""
import argparse
import csv
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np

ROUNDS = Path(__file__).resolve().parent.parent / "data" / "processed" / "rounds.csv"
LABELS = ["full", "half", "save"]
TO_LABEL = {"eco": "save", "light": "save", "half": "half", "full": "full"}

MATCH_VIEW = [
    "won_last", "loss_streak", "score_diff", "attacking", "after_pistol", "last_of_half",
    "overtime", "prev_full", "prev_half", "prev_save", "fights_after_loss",
]
FULL_VIEW = MATCH_VIEW + ["money", "kept_gear"]


def load_rounds(path):
    if not Path(path).exists():
        raise SystemExit(f"{path} not found. Run core/parse_match.py first.")
    with open(path, newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    if not rows or "loadout_start" not in rows[0]:
        raise SystemExit("rounds.csv is from an older parser. Run core/parse_match.py again.")
    return rows


def build_examples(rows):
    """One example per team per non-pistol round, using only what came before it."""
    games = defaultdict(list)
    for r in rows:
        games[(r["series_id"], r["session"], r["game_id"], r["team_id"])].append(r)

    examples = []
    for game in games.values():
        game.sort(key=lambda r: int(r["round"]))
        score, streak, prev = 0, 0, None
        for r in game:
            no = int(r["round"])
            if no == 13 or no >= 25:
                streak = 0  # the economy resets at half time and in overtime
            usable = r["buy_type"] in TO_LABEL and r["money_start"] and r["loadout_start"]
            if usable and prev and int(prev["round"]) == no - 1:
                before = TO_LABEL.get(prev["buy_type"])
                examples.append({
                    "row": r, "label": TO_LABEL[r["buy_type"]],
                    "won_last": int(prev["won"] == "1"), "loss_streak": min(streak, 3),
                    "score_diff": score, "attacking": int(r["side"].lower().startswith("att")),
                    "after_pistol": int(no in (2, 14)), "last_of_half": int(no in (12, 24)),
                    "overtime": int(no >= 25),
                    "prev_full": int(before == "full"), "prev_half": int(before == "half"),
                    "prev_save": int(before == "save"),
                    "money": int(r["money_start"]) / 1000, "kept_gear": int(r["loadout_start"]) / 1000,
                })
            if r["won"] == "1":
                score, streak = score + 1, 0
            elif r["won"] == "0":
                score, streak = score - 1, streak + 1
            prev = r
    add_habits(examples)
    return examples


def add_habits(examples, strength=20):
    """How often a team still buys (half or full) after a loss, from EARLIER matches only.

    Teams with little history are pulled towards the average of all teams.
    """
    by_match = defaultdict(list)
    for e in examples:
        by_match[e["row"]["series_id"]].append(e)
    team, everyone = defaultdict(lambda: [0, 0]), [0, 0]
    for sid in match_order(examples):
        average = (everyone[0] + 5) / (everyone[1] + 10)
        for e in by_match[sid]:
            bought, seen = team[e["row"]["team_id"]]
            e["fights_after_loss"] = (bought + strength * average) / (seen + strength)
        for e in by_match[sid]:
            if not e["won_last"]:
                for count in (team[e["row"]["team_id"]], everyone):
                    count[0] += e["label"] != "save"
                    count[1] += 1


def match_order(examples):
    first = {}
    for e in examples:
        sid, at = e["row"]["series_id"], e["row"]["started_at"]
        first[sid] = min(first.get(sid, at), at)
    return sorted(first, key=lambda s: (first[s], s))


def split(examples, test_share=0.25):
    order = match_order(examples)
    if len(order) < 4:
        raise SystemExit("Need at least 4 matches. Parse more with core/parse_match.py --find ...")
    newest = set(order[-max(1, round(len(order) * test_share)):])
    return ([e for e in examples if e["row"]["series_id"] not in newest],
            [e for e in examples if e["row"]["series_id"] in newest])


def features(examples, names):
    return [[e[n] for n in names] for e in examples]


def rule_probabilities(train, test, key):
    """Simple rule: how often each buy happened in the same situation."""
    overall = Counter(e["label"] for e in train)
    groups = defaultdict(Counter)
    for e in train:
        groups[key(e)][e["label"]] += 1
    out = []
    for e in test:
        g = groups[key(e)]
        out.append([(g[lab] + 5 * (overall[lab] + 1) / (len(train) + 3)) / (sum(g.values()) + 5) for lab in LABELS])
    return out


class BuyModel:
    """Multinomial logistic regression, written with NumPy only.

    Each buy type gets a score: a weighted sum of the features. The scores are
    turned into percentages. Training finds the weights that fit past rounds
    best, with a small penalty on large weights so it does not memorise them.
    """

    def fit(self, x, labels, penalty=1.0, steps=50):
        x = np.asarray(x, dtype=float)
        self.mean, self.scale = x.mean(axis=0), x.std(axis=0)
        self.scale[self.scale == 0] = 1.0
        x = self._prepare(x)
        y = np.array([[label == name for name in LABELS] for label in labels], dtype=float)
        n_features, n_labels = x.shape[1], len(LABELS)
        shrink = np.full(n_features, penalty)
        shrink[-1] = 1e-6  # the constant term is (almost) free
        self.weights = np.zeros((n_features, n_labels))
        loss = self._loss(x, y, shrink, self.weights)
        for _ in range(steps):  # Newton's method
            p = self._softmax(x @ self.weights)
            slope = x.T @ (p - y) + shrink[:, None] * self.weights
            curve = np.zeros((n_features * n_labels, n_features * n_labels))
            for i in range(n_labels):
                for j in range(n_labels):
                    w = p[:, i] * ((i == j) - p[:, j])
                    curve[i * n_features:(i + 1) * n_features, j * n_features:(j + 1) * n_features] = (x * w[:, None]).T @ x
            curve += np.diag(np.tile(shrink, n_labels))
            move = np.linalg.solve(curve, slope.T.ravel()).reshape(n_labels, n_features).T
            size = 1.0
            while size > 1e-6:  # take a smaller step if a full one overshoots
                new = self.weights - size * move
                new_loss = self._loss(x, y, shrink, new)
                if new_loss <= loss:
                    break
                size /= 2
            else:
                break
            gain, self.weights, loss = loss - new_loss, new, new_loss
            if gain < 1e-9:
                break
        return self

    def predict(self, x):
        return self._softmax(self._prepare(np.asarray(x, dtype=float)) @ self.weights).tolist()

    def _prepare(self, x):
        return np.column_stack([(x - self.mean) / self.scale, np.ones(len(x))])

    @staticmethod
    def _softmax(z):
        z = np.exp(z - z.max(axis=1, keepdims=True))
        return z / z.sum(axis=1, keepdims=True)

    def _loss(self, x, y, shrink, weights):
        p = self._softmax(x @ weights)
        return -np.sum(y * np.log(np.clip(p, 1e-15, 1))) + 0.5 * np.sum(shrink[:, None] * weights ** 2)


def train_model(train, names):
    labels = [e["label"] for e in train]
    if set(labels) != set(LABELS):
        raise SystemExit("The training matches do not contain all three buy types. Parse more matches.")
    return BuyModel().fit(features(train, names), labels)


def accuracy(truth, guesses):
    return sum(t == g for t, g in zip(truth, guesses)) / len(truth)


def log_loss(truth, probs):
    """Punishes confident wrong answers. Lower is better."""
    return -sum(np.log(max(p[LABELS.index(t)], 1e-15)) for t, p in zip(truth, probs)) / len(truth)


def pick(probs):
    return [LABELS[max(range(3), key=lambda i: p[i])] for p in probs]


def main():
    ap = argparse.ArgumentParser(description="BlindLoad Buy Radar")
    ap.add_argument("--rounds", default=str(ROUNDS))
    ap.add_argument("--show", type=int, default=0, help="example predictions to print")
    args = ap.parse_args()

    examples = build_examples(load_rounds(args.rounds))
    train, test = split(examples)
    truth = [e["label"] for e in test]
    matches = lambda ex: len({e["row"]["series_id"] for e in ex})
    print(f"Learned from {len(train)} team-rounds in {matches(train)} older matches")
    print(f"Tested on    {len(test)} team-rounds in the {matches(test)} newest matches")
    print("Buys in the test matches:", dict(Counter(truth)))

    money = sorted(e["money"] for e in examples)
    print(f"Team money at round start (thousands): low {money[0]:.1f}, middle {money[len(money) // 2]:.1f}, high {money[-1]:.1f}")

    full = train_model(train, FULL_VIEW)
    results = {
        "Rule: always the usual buy": rule_probabilities(train, test, lambda e: 0),
        "Rule: last result + last buy": rule_probabilities(
            train, test, lambda e: (e["won_last"], e["prev_full"], e["prev_half"], e["after_pistol"])),
        "Rule: money + gear bands": rule_probabilities(train, test, lambda e: int((e["money"] + e["kept_gear"]) // 5)),
        "Buy Radar (match view)": train_model(train, MATCH_VIEW).predict(features(test, MATCH_VIEW)),
        "Buy Radar (full view)": full.predict(features(test, FULL_VIEW)),
    }
    print(f"\n{'':32}{'correct':>9}{'log loss':>10}   (log loss: lower is better)")
    for name, probs in results.items():
        print(f"{name:32}{accuracy(truth, pick(probs)):>9.0%}{log_loss(truth, probs):>10.3f}")

    probs = results["Buy Radar (full view)"]
    guesses = pick(probs)
    print("\nFull view, by what really happened:")
    print(f"  {'':12}" + "".join(f"{'said ' + g:>11}" for g in LABELS))
    for real in LABELS:
        print(f"  {'was ' + real:12}" + "".join(
            f"{sum(t == real and g == guess for t, g in zip(truth, guesses)):>11}" for guess in LABELS))

    print("\nCan the percentages be trusted? (full view)")
    for low, high in ((0, .6), (.6, .8), (.8, 1.01)):
        hits = [(max(p), t == g) for p, t, g in zip(probs, truth, guesses) if low <= max(p) < high]
        if hits:
            print(f"  said {sum(h[0] for h in hits) / len(hits):.0%} on average, "
                  f"was right {sum(h[1] for h in hits) / len(hits):.0%}  ({len(hits)} rounds)")

    if args.show:
        print("\nExamples (contains match data, do not share):")
        step = max(1, len(test) // args.show)
        for e, p in list(zip(test, probs))[::step][:args.show]:
            r = e["row"]
            chances = ", ".join(f"{lab} {x:.0%}" for x, lab in sorted(zip(p, LABELS), reverse=True))
            print(f"  {r['map']} round {r['round']}, {r['team']}: {chances}  -> really: {e['label']}")


if __name__ == "__main__":
    main()
