"""BlindLoad data probe (GRID starter format).

Streams ONE match feed from the hackathon data repo and reports which fields
exist, so we can confirm the data supports BlindLoad before writing the parser.

By default it prints field PATHS and TYPES only, never values. Use --examples
to also show short example values, and keep that output private: the data is
licensed for the hackathon only.

Usage:
    python core/probe.py --series 2748743
    python core/probe.py --series 2748743 --data-dir ../stl-hackathon-2026-grid-starter
    python core/probe.py --series 2748743 --max-envelopes 400000

The data folder can also come from the STL_DATA_DIR environment variable. Without
either, the data repo is looked for inside this project, then next to it.
Needs:  pip install zstandard      (Python 3.14+ has zstd built in)
"""
import argparse
import io
import json
import os
from collections import Counter, defaultdict
from pathlib import Path

zstandard = None
builtin_zstd = None
try:
    import zstandard
except ImportError:
    try:
        from compression import zstd as builtin_zstd  # Python 3.14+
    except ImportError:
        pass

# Event types BlindLoad cares about.
FOCUS = [
    "player-killed-player",
    "player-damaged-player",
    "player-used-ability",
    "game-started-round",
    "team-won-round",
    "round-started-freezetime",
    "player-completed-plantBomb",
]
SAMPLE_PER_TYPE = 300   # events per focus type to inspect
FULL_STATES_TO_SAMPLE = 15

# (label, where to look, path must contain one of these words, optional path prefix)
NEEDS = [
    ("Weapon named on kill events", "kill", ["weapon"], None),
    ("Source (weapon/ability) on damage events", "damage", ["source.name"], None),
    ("Killer position on kill events", "kill", ["position"], "actor"),
    ("Victim position on kill events", "kill", ["position"], "target"),
    ("Player inventory (full state)", "full", ["inventory"], None),
    ("Player position (full state)", "full", ["position"], None),
    ("Team money / credits (full state)", "full", ["money", "credit"], None),
    ("Loadout value (full state)", "full", ["loadoutvalue", "loadout"], None),
    ("Armor / shields (full state)", "full", ["armor", "armour", "shield"], None),
    ("Side attack / defense (full state)", "full", ["side"], None),
    ("Rounds / segments (full state)", "full", ["segments"], None),
    ("Map bounds (full state)", "full", ["bounds"], None),
    ("Abilities / ultimate (full state)", "full", ["abilit", "ultimate"], None),
    ("Caster position on ability events", "ability", ["position"], "actor"),
]
FULL_KEYWORDS = [
    "weapon", "inventory", "position", "money", "credit", "loadout", "armor",
    "armour", "shield", "side", "segments", "bounds", "abilit", "ultimate",
    "alive", "health", "map",
]


def default_data_dir():
    """STL_DATA_DIR if set, else the data repo inside this project, else next to it."""
    if os.environ.get("STL_DATA_DIR"):
        return os.environ["STL_DATA_DIR"]
    project = Path(__file__).resolve().parent.parent
    inside = project / "stl-hackathon-2026-grid-starter"
    return str(inside if inside.exists() else project.parent / inside.name)


def open_feed(path: Path):
    if zstandard is not None:
        reader = zstandard.ZstdDecompressor().stream_reader(open(path, "rb"))
        return io.TextIOWrapper(reader, encoding="utf-8")
    if builtin_zstd is not None:
        return builtin_zstd.open(path, "rt", encoding="utf-8")
    raise SystemExit("Install zstandard first:  pip install zstandard")


def walk(obj, prefix, out, ex=None, depth=0):
    """Record every (field path, type). Lists collapse to [], big id-keyed dicts to {key}."""
    if depth > 14:
        return
    if isinstance(obj, dict):
        items = list(obj.items())
        # Collapse only dicts keyed by ids (keys with digits), not records with many fields
        if len(items) > 40 and sum(any(c.isdigit() for c in str(k)) for k, _ in items) > len(items) / 2:
            items = [("{key}", v) for _, v in items[:3]]
        for key, value in items:
            walk(value, f"{prefix}.{key}" if prefix else str(key), out, ex, depth + 1)
    elif isinstance(obj, list):
        for item in obj[:5]:
            walk(item, prefix + "[]", out, ex, depth + 1)
    else:
        key = (prefix, type(obj).__name__)
        out[key] += 1
        if ex is not None and key not in ex:
            ex[key] = repr(obj)[:40]


def show(counter, ex=None, only_keywords=None, limit=120):
    rows = sorted(counter.items(), key=lambda kv: kv[0][0])
    if only_keywords:
        rows = [r for r in rows if any(k in r[0][0].lower() for k in only_keywords)]
    for (path, typ), n in rows[:limit]:
        tail = f"   e.g. {ex[(path, typ)]}" if ex and (path, typ) in ex else ""
        print(f"    {path}  <{typ}>  x{n}{tail}")
    if len(rows) > limit:
        print(f"    ... {len(rows) - limit} more paths")


def probe_supplement(path: Path, show_examples: bool):
    if not path.exists():
        print("\nNo ability supplement file for this series.")
        return
    print(f"\nAbility supplement: {path.name}")
    out, ex = Counter(), {} if show_examples else None
    with open_feed(path) as f:
        for i, line in enumerate(f):
            if i >= 200:
                break
            if line.strip():
                walk(json.loads(line), "", out, ex)
    show(out, ex)


def main():
    ap = argparse.ArgumentParser(description="BlindLoad data probe")
    ap.add_argument("--series", default="2748743", help="GRID series id")
    ap.add_argument("--game", default="val", choices=["val", "lol"])
    ap.add_argument("--data-dir", default=default_data_dir())
    ap.add_argument("--max-envelopes", type=int, default=200000)
    ap.add_argument("--examples", action="store_true", help="also print short example values (keep private)")
    ap.add_argument("--all-full", action="store_true", help="print every full-state path, not just keyword matches")
    args = ap.parse_args()

    root = Path(args.data_dir)
    feed = root / args.game / f"events_{args.series}_grid.jsonl.zst"
    if not feed.exists():
        raise SystemExit(
            f"Feed not found: {feed}\n"
            f"Clone the hackathon data repo next to this project, or pass --data-dir.\n"
            f"Series ids are listed in {root / args.game / 'series.csv'}"
        )

    type_counts = Counter()
    sampled = Counter()
    groups = defaultdict(Counter)
    group_ex = defaultdict(dict)
    full_paths, full_ex = Counter(), {}
    envelopes = bad_lines = n_full = full_sampled = 0
    truncated = False

    print(f"Probing {feed.name} (streaming, up to {args.max_envelopes:,} envelopes)...")
    with open_feed(feed) as f:
        for line in f:
            if envelopes >= args.max_envelopes:
                truncated = True
                break
            line = line.strip()
            if not line:
                continue
            try:
                env = json.loads(line)
            except json.JSONDecodeError:
                bad_lines += 1
                continue
            envelopes += 1
            for ev in env.get("events", []):
                t = ev.get("type", "?")
                type_counts[t] += 1
                if t in FOCUS and sampled[t] < SAMPLE_PER_TYPE:
                    sampled[t] += 1
                    slim = {k: v for k, v in ev.items() if k not in ("seriesState", "id")}
                    walk(slim, "", groups[t], group_ex[t] if args.examples else None)
                if ev.get("includesFullState") and ev.get("seriesState"):
                    n_full += 1
                    if full_sampled < FULL_STATES_TO_SAMPLE and n_full % 25 == 1:
                        full_sampled += 1
                        walk(ev["seriesState"], "", full_paths, full_ex if args.examples else None)

    print(f"\nRead {envelopes:,} envelopes" + (" (stopped early; raise --max-envelopes to read more)" if truncated else " (whole file)"))
    if bad_lines:
        print(f"Skipped {bad_lines} unreadable lines")
    print(f"Full-state events: {n_full:,} (sampled {full_sampled})")

    print("\nEvent types (most common):")
    for name, n in type_counts.most_common(30):
        print(f"  {n:>8}  {name}")

    for t in FOCUS:
        if sampled[t]:
            print(f"\nFields in '{t}' events (sampled {sampled[t]}):")
            show(groups[t], group_ex[t] if args.examples else None)
        else:
            print(f"\n'{t}': not seen in the part of the file that was read")

    print("\nFields inside full series states" + ("" if args.all_full else " (keyword matches only; use --all-full for everything)") + ":")
    show(full_paths, full_ex if args.examples else None, None if args.all_full else FULL_KEYWORDS, limit=250)

    # Checklist
    where = {
        "kill": {p for (p, _) in groups["player-killed-player"]},
        "damage": {p for (p, _) in groups["player-damaged-player"]},
        "ability": {p for (p, _) in groups["player-used-ability"]},
        "full": {p for (p, _) in full_paths},
    }
    print("\nDoes the data have what BlindLoad needs?")
    for label, group, words, prefix in NEEDS:
        hits = [p for p in where[group]
                if any(w in p.lower() for w in words) and (prefix is None or p.startswith(prefix))]
        if hits:
            print(f"  [FOUND]   {label}")
            for h in sorted(hits)[:4]:
                print(f"              {h}")
        else:
            print(f"  [MISSING] {label}")

    probe_supplement(root / "val-ability-supplements" / f"{args.series}.jsonl.zst", args.examples) if args.game == "val" else None

    print("\nA matching name does not prove the field holds what we need. Check each FOUND path by hand.")
    print("Remember: this output describes licensed data. Share paths with teammates, not raw values.")


if __name__ == "__main__":
    main()
