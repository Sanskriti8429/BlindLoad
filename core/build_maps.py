"""BlindLoad map builder: works out the real shape of each map from match data.

    python core/build_maps.py

No map files or pictures from the game are used. Everything comes from the
hackathon data:

  1. The ability files hold exact 3D positions. Over all matches that is
     hundreds of thousands of places where somebody stood.
  2. Places that connect form a floor. A floor above another floor is an upper
     level, such as heaven. A small raised floor is the top of a box.
  3. A steady slope is a ramp or a staircase.
  4. Players are about 42 cm wide on each side, so a wall starts 42 cm past the
     last place anyone could stand.
  5. Shots that keep crossing the same gap in a wall show an opening.

Writes one file per map to data/processed/maps/. They contain GRID data, so
they stay on this computer like the rest of the data folder.
"""
import argparse
import csv
import io
import json
import re
import sys
import time
from collections import defaultdict
from multiprocessing import Pool, cpu_count
from pathlib import Path

import numpy as np
import zstandard

PROJECT = Path(__file__).resolve().parent.parent
CELL = 20      # centimetres in one square
BODY = 42      # half the width of a player
EYE = 160      # eye height above the feet
GUNS = set("classic shorty frenzy ghost sheriff bandit stinger spectre bucky judge bulldog guardian phantom vandal marshal outlaw "
           "operator ares odin".split())
NONE = -32000  # "nothing here" in a height table


# ---- reading
def games_of(root):
    with open(root / "meta" / "games.csv", newline="", encoding="utf-8-sig") as f:
        return {(r["series_id"], r["game_id"]): r["map"].strip().lower() for r in csv.DictReader(f) if r["title"] == "val"}


def read_places(job):
    """Exact standing places from one ability file: x, y, z in centimetres."""
    path, games = job
    series, out = path.name.split(".")[0], defaultdict(list)
    with zstandard.open(path, "rt", encoding="utf-8") as f:
        for line in f:
            c = json.loads(line)
            name = games.get((series, c["game_id"]))
            for frame in (c.get("frame_before"), c.get("frame_after")) if name else ():
                if frame and frame.get("position") and abs((frame.get("velocity") or {}).get("z", 0)) < 1:  # not jumping or falling
                    p = frame["position"]
                    if p["z"] > -2000:
                        out[name].append((p["x"], p["y"], p["z"]))
    return series, {k: np.array(v, np.float32) for k, v in out.items()}


def read_shots(job):
    """Where the shooter and the person hit were standing, for every gun hit."""
    path, games = job
    series, out = re.search(r"(\d{5,})", path.name)[1], defaultdict(set)
    with open(path, "rb") as f:
        for line in io.BufferedReader(zstandard.ZstdDecompressor().stream_reader(f), 1 << 20):
            if b'"player-damaged-player"' not in line:
                continue
            for ev in json.loads(line)["events"]:
                if ev.get("type") != "player-damaged-player":
                    continue
                try:
                    source = ev["actor"]["stateDelta"]["game"]["damageDealtSources"][0]["source"]["name"]
                    a, b = ev["actor"]["state"]["game"]["position"], ev["target"]["state"]["game"]["position"]
                    name = games.get((series, ev["seriesStateDelta"]["games"][-1]["id"]))
                    if name and source in GUNS:
                        out[name].add((round(a["x"]), round(a["y"]), round(b["x"]), round(b["y"])))
                except (KeyError, IndexError, TypeError):
                    pass
    return series, {k: np.array(sorted(v), np.int32) for k, v in out.items()}


# ---- small picture tools (NumPy only)
def shift(m, dx, dy, fill=0):
    out, (h, w) = np.full_like(m, fill), m.shape
    out[max(0, dx):h + min(0, dx), max(0, dy):w + min(0, dy)] = m[max(0, -dx):h + min(0, -dx), max(0, -dy):w + min(0, -dy)]
    return out


def disc(r):
    n = int(r)
    return [(a, b) for a in range(-n, n + 1) for b in range(-n, n + 1) if a * a + b * b <= r * r + 0.01]


def away(m, reach):
    """Distance in squares to the nearest 'yes', up to reach."""
    far = float(reach + 1) ** 2
    best = np.where(m, 0.0, far)
    for flip in (False, True):
        a = best.T if flip else best
        out = a.copy()
        for d in range(1, int(reach) + 1):
            out[d:] = np.minimum(out[d:], a[:-d] + d * d)
            out[:-d] = np.minimum(out[:-d], a[d:] + d * d)
        best = out.T if flip else out
    return np.sqrt(np.minimum(best, far))


def grow(m, r):
    return away(m, r) <= r


def shrink(m, r):
    return ~grow(~m, r)


def blur(a, sigma):
    n = int(3 * sigma)
    k = np.exp(-0.5 * (np.arange(-n, n + 1) / sigma) ** 2)
    k /= k.sum()
    for flip in (False, True):
        b = a.T if flip else a
        out = b * k[n]
        for d in range(1, n + 1):
            out[d:] += b[:-d] * k[n + d]
            out[:-d] += b[d:] * k[n - d]
        a = out.T if flip else out
    return a


def join(n, a, b):
    """Group numbers for n things, given pairs that belong together."""
    group = np.arange(n)
    while True:
        low = np.minimum(group[a], group[b])
        new = group.copy()
        np.minimum.at(new, group[a], low)
        np.minimum.at(new, group[b], low)
        new = np.minimum(new, new[new])
        while (new != new[new]).any():
            new = new[new]
        if (new == group).all():
            return np.unique(group, return_inverse=True)[1]
        group = new


def islands(m):
    """Numbers the separate areas of a yes/no picture from 1; 0 is 'no'."""
    ids = np.full(m.shape, -1)
    ids[m] = np.arange(m.sum())
    a = np.concatenate([ids[:-1][m[:-1] & m[1:]], ids[:, :-1][m[:, :-1] & m[:, 1:]]])
    b = np.concatenate([ids[1:][m[:-1] & m[1:]], ids[:, 1:][m[:, :-1] & m[:, 1:]]])
    out = np.zeros(m.shape, int)
    out[m] = join(int(m.sum()), a, b) + 1
    return out


def spread(values, known, want, steps=400):
    """Fills in missing heights from the closest known ones."""
    v, k = np.where(known, values, 0).astype(float), known.copy()
    near = ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1))
    for _ in range(steps):
        todo = want & ~k
        if not todo.any():
            break
        total, n = np.zeros(v.shape), np.zeros(v.shape)
        for a, b in near:
            total += shift(v * k, a, b)
            n += shift(k, a, b, False)
        new = todo & (n > 0)
        if not new.any():
            break
        v[new] = total[new] / n[new]
        k |= new
    return v, k


# ---- from places to floors
def lift(points, shots):
    """Shots say where people stood but not how high. Gives them the height of the
    exact places close by, and leaves them out where that could be two floors."""
    if shots is None or not len(shots):
        return np.zeros((0, 3), np.float32)
    corner = np.floor(points[:, :2].min(0) / CELL).astype(int) - 12
    size = tuple(np.floor(points[:, :2].max(0) / CELL).astype(int) - corner + 13)
    at = tuple((np.floor(points[:, :2] / CELL).astype(int) - corner).T)
    low, high = np.full(size, 1e9), np.full(size, -1e9)
    np.minimum.at(low, at, points[:, 2])
    np.maximum.at(high, at, points[:, 2])
    a, b = low, high
    for x, y in disc(5):
        a, b = np.minimum(a, shift(low, x, y, 1e9)), np.maximum(b, shift(high, x, y, -1e9))
    spots = np.unique(shots.reshape(-1, 2), axis=0).astype(np.float32)
    x, y = (np.floor(spots / CELL).astype(int) - corner).T
    ok = (x >= 0) & (y >= 0) & (x < size[0]) & (y < size[1])
    spots, x, y = spots[ok], x[ok], y[ok]
    ok = (a[x, y] < 1e8) & (b[x, y] - a[x, y] < 60)
    return np.column_stack([spots[ok], (a[x, y] + b[x, y])[ok] / 2]).astype(np.float32)


def surfaces(points, series):
    """Groups standing places into connected surfaces.
    Returns the corner of the grid, its size, and for each surface: its squares, heights and counts."""
    corner = np.floor(points[:, :2].min(0) / CELL).astype(int) - 12
    at = np.floor(points[:, :2] / CELL).astype(int) - corner
    size = tuple(at.max(0) + 13)
    z, flat = points[:, 2], at[:, 0] * size[1] + at[:, 1]
    order = np.lexsort((z, flat))
    flat, z, series = flat[order], z[order], series[order]
    new = np.r_[True, (np.diff(flat) != 0) | (np.diff(z) > 45)]
    node = np.cumsum(new) - 1
    first, n = np.flatnonzero(new), np.bincount(node)
    cell, height = flat[first], z[first + n // 2]
    start = np.full(size[0] * size[1] + 1, -1)
    start[cell[::-1]] = np.arange(len(cell))[::-1]
    pairs = []
    crowd = np.zeros(size)
    np.add.at(crowd.reshape(-1), flat, 1)
    alone = blur(crowd, 5).reshape(-1)[cell] < 0.5  # few people came here, so their places lie further apart
    for a, b in disc(6):
        if (a, b) <= (0, 0):
            continue
        far = np.hypot(a, b) > 2.9
        reach = 45 if far else 14 + 0.85 * CELL * float(np.hypot(a, b))
        other = start[np.clip(cell + a * size[1] + b, 0, len(start) - 1)]
        for up in range(4):  # a square can hold several levels
            j = other + up
            ok = (other >= 0) & (j < len(cell)) & (alone | (not far))
            ok[ok] = cell[j[ok]] == cell[ok] + a * size[1] + b
            ok[ok] = np.abs(height[j[ok]] - height[ok]) <= reach
            pairs.append(np.stack([np.flatnonzero(ok), j[ok]]))
    a, b = np.concatenate(pairs, axis=1)
    group = join(len(cell), a, b)
    of_point = group[node]
    seen = np.unique(np.stack([of_point, series]), axis=1)[0]
    matches, total = np.bincount(seen, minlength=group.max() + 1), np.bincount(of_point)
    out = []
    for g in np.flatnonzero((matches >= 4) & (total >= 10)):  # one odd moment is not a floor
        todo = [np.flatnonzero(group == g)]
        for _ in range(8):  # heaven can be joined to the floor below it by stairs: cut it off half way up
            mine = todo.pop(0)
            sort = mine[np.lexsort((height[mine], cell[mine]))]
            twice = np.flatnonzero((np.diff(cell[sort]) == 0) & (np.diff(height[sort]) > 150))
            if len(twice) < 6:
                todo.append(mine)
                break
            low, high = np.median(height[sort[twice]]), np.median(height[sort[twice + 1]])
            above = np.zeros(len(cell), bool)
            above[mine[height[mine] > (low + high) / 2]] = True
            keep = above[a] & above[b]
            part = join(len(cell), a[keep], b[keep])
            tops = np.unique(part[sort[twice + 1]][above[sort[twice + 1]]])
            upper = above & np.isin(part, tops)
            if not upper.any() or upper[mine].all():
                todo.append(mine)
                break
            todo += [mine[upper[mine]]]
            todo.insert(0, mine[~upper[mine]])
        out += [{"cells": cell[t], "z": height[t], "n": n[t], "matches": int(matches[g])} for t in todo if len(t)]
    return corner, size, sorted(out, key=lambda s: -len(s["cells"]))


def fill(mask, count):
    """Decides which squares are really empty. A round patch is only empty when
    so many people stood around it that somebody would have been inside."""
    near = blur(grow(mask, 2).astype(float), 5)
    density = blur(count.astype(float), 5) / np.maximum(near, 1e-6)
    empty = np.zeros(mask.shape, bool)
    gap = away(mask, 13)
    for r in (2, 2.5, 3, 4, 5, 6, 8):  # even a thin pole keeps people 42 cm away, so nothing smaller is real
        patch = grow(gap > r, r)  # squares inside an empty circle of this size
        empty |= patch & ((density * np.pi * r * r > 9) | (r == 8))
    for _ in range(3):  # circles don't reach into corners: grow into them where plenty of people walked
        empty |= grow(empty, 1) & ~mask & (density > 1.3)
    return ~empty | mask, density


def crossing(solid, a, b, steps=220):
    """How many metres of wall lie on each straight line from a to b."""
    t, out = (np.arange(steps) + 0.5) / steps, np.empty(len(a), np.float32)
    for i in range(0, len(a), 20000):
        p = (a[i:i + 20000, None] + (b - a)[i:i + 20000, None] * t[None, :, None]).astype(int)
        out[i:i + 20000] = solid[p[..., 0].clip(0, solid.shape[0] - 1), p[..., 1].clip(0, solid.shape[1] - 1)].mean(1)
    return out * np.hypot(*(b - a).T) * CELL / 100


def seen_through(solid, shots, corner):
    """Counts, for each wall square, the shots that really passed over or through it.
    Recorded positions can lag behind, so a shot only counts when it would still
    hit the wall if either player had stood up to a metre to the side.
    Returns the count for thin walls, and for wide places that turn out to be open drops."""
    count, wide = np.zeros(solid.shape), np.zeros(solid.shape)
    if shots is None or not len(shots):
        return count, wide
    a, b = shots[:, :2] / CELL - corner, shots[:, 2:] / CELL - corner
    length = crossing(solid, a, b)
    keep = length > 0
    a, b, length = a[keep], b[keep], length[keep]
    best = length.copy()
    steps = [(0, 0), (4, 0), (-4, 0), (0, 4), (0, -4), (3, 3), (-3, -3), (3, -3), (-3, 3)]
    for i in steps:
        for j in steps:
            left = np.flatnonzero(best > 0)
            best[left] = np.minimum(best[left], crossing(solid, a[left] + i, b[left] + j, 150))
    for out, keep in ((count, (best > 0) & (length < 2.2)), (wide, best > 2)):
        draw(out, solid, a[keep], b[keep])
    return count, wide


def draw(count, solid, a, b):
    """Adds 1 to every solid square that a line passes."""
    t = (np.arange(400) + 0.5) / 400
    for i in range(0, len(a), 5000):
        p = (a[i:i + 5000, None] + (b - a)[i:i + 5000, None] * t[None, :, None]).astype(int)
        x, y = p[..., 0].clip(0, solid.shape[0] - 1), p[..., 1].clip(0, solid.shape[1] - 1)
        hit = solid[x, y]
        line = np.repeat(np.arange(len(p)), 400)[hit.ravel()]
        square = np.unique(np.stack([line, (x * solid.shape[1] + y).ravel()[hit.ravel()]]), axis=1)[1]
        count += np.bincount(square, minlength=solid.size).reshape(solid.shape)


FLOOR, BOX, WALL, LOW, OPENING, STAIRS, DROP = 1, 2, 3, 4, 5, 6, 7


def shape(points, series, shots):
    extra = lift(points, shots)
    points, series = np.concatenate([points, extra]), np.concatenate([series, np.full(len(extra), -1, series.dtype)])
    corner, size, found = surfaces(points, series)
    pieces = []
    for s in found:
        raw, z, count = np.zeros(size, bool), np.zeros(size), np.zeros(size)
        raw.flat[s["cells"]], z.flat[s["cells"]] = True, s["z"]
        np.add.at(count.reshape(-1), s["cells"], s["n"])
        x, y = np.nonzero(raw)
        cut = np.s_[max(0, x.min() - 14):x.max() + 15, max(0, y.min() - 14):y.max() + 15]  # work on the part that matters
        full = np.zeros(size, bool)
        clean, density = fill(raw[cut], count[cut])
        if clean.sum() > 60:  # take the fuzz off the edges, more where few people walked
            sharp, soft = blur(clean.astype(float), 0.8) > 0.5, blur(clean.astype(float), 4) > 0.5
            trail = grow(blur(raw[cut].astype(float), 2.5) > 0.042, 1.5)  # several people in a row: a narrow walkway, not fuzz
            clean = np.where(blur((density > 0.7).astype(float), 3) > 0.5, sharp, soft | (sharp & trail))
        full[cut] = clean
        height = np.zeros(size)
        height[cut], _ = spread(z[cut], raw[cut], full[cut])
        even = blur(full[cut].astype(float), 1.0)  # a person bobs a few centimetres, a floor doesn't
        near = np.where(full[cut], blur(height[cut] * full[cut], 1.0) / np.maximum(even, 1e-6), 0)
        many = np.maximum(count[cut], 0.02 * full[cut])  # where few people walked, one crouch looks like a bump: average over a wider area
        wide = np.where(full[cut], blur(height[cut] * many, 3.0) / np.maximum(blur(many, 3.0), 1e-6), 0)
        trust = np.clip((blur(np.minimum(density, 9), 2) - 0.8) / 1.2, 0, 1)
        height[cut] = near * trust + np.where(np.abs(wide - near) < 40, wide, near) * (1 - trust)
        pieces.append({"raw": raw, "mask": full, "z": height, "area": full.sum() * CELL * CELL / 1e4})

    # lowest floor first, and at most one more floor above it
    h0, h1, owner = np.full(size, float(NONE)), np.full(size, float(NONE)), np.full(size, -1)
    for i, p in enumerate(sorted(pieces, key=lambda p: -p["area"])):
        here, z = p["mask"], p["z"]
        free = here & (h0 == NONE)
        h0[free], owner[free] = z[free], i
        both = here & ~free
        over, under = both & (z - h0 > 170), both & (h0 - z > 170)
        h1[over] = np.where(h1[over] == NONE, z[over], h1[over])
        h1[under], h0[under], owner[under] = h0[under], z[under], i
        step = both & ~over & ~under & p["raw"] & (z > h0)  # the top of something low
        h0[step], owner[step] = z[step], i
    pieces.sort(key=lambda p: -p["area"])

    # Few people walk through the starting areas, so gaps there of up to 4 m are closed
    everyone = np.zeros(size)
    np.add.at(everyone, tuple((np.floor(points[:, :2] / CELL).astype(int) - corner).T), 1)
    quiet = blur(everyone, 6) / np.maximum(blur(grow(h0 != NONE, 2).astype(float), 6), 1e-6) < 0.6
    bridge = shrink(grow(h0 != NONE, 10), 10) & (h0 == NONE) & quiet
    top, bottom = np.full(size, -1e9), np.full(size, 1e9)
    for a, b in disc(9)[::3]:  # never fill the air beside a drop
        top, bottom = np.maximum(top, shift(np.where(h0 != NONE, h0, -1e9), a, b, -1e9)), np.minimum(bottom, shift(np.where(h0 != NONE, h0, 1e9), a, b, 1e9))
    bridge &= top - bottom < 170
    z, reached = spread(h0, h0 != NONE, bridge, 12)
    bridge &= reached
    h0[bridge] = z[bridge]
    owner[bridge] = 0

    # the floor goes on for 42 cm past the last place somebody could stand
    stand = h0 != NONE
    reach = BODY / CELL
    low = np.where(stand, h0, 1e9)
    near, whose = np.full(size, 1e9), np.full(size, -1)
    side = range(-round(reach), round(reach) + 1)
    for a in side:
        for b in side:  # beside a drop, that strip belongs to the lower side
            there = shift(low, a, b, 1e9)
            better = there < near - 1
            near[better], whose[better] = there[better], shift(owner, a, b, -1)[better]
    edge = ~stand & (near < 1e8)
    h0[edge], owner[edge] = near[edge], whose[edge]
    floor = stand | edge
    solid = ~floor
    kind = np.where(floor, FLOOR, 0)

    # specks far from everything are odd moments, not places
    land = islands(floor)
    big = np.bincount(land.ravel())
    big[0] = 0
    visits = np.bincount(land.ravel(), everyone.ravel())
    stray = floor & ((big < 0.02 * big.max()) & (visits < 80))[land]
    h0[stray], h1[stray], kind[stray], owner[stray] = NONE, NONE, 0, -1
    floor &= ~stray
    solid = ~floor

    # boxes: small raised floors, and whatever is left of the block they stand on
    around = np.full(size, 1e9)
    for a, b in disc(4):
        around = np.minimum(around, shift(np.where(floor, h0, 1e9), a, b, 1e9))
    for i, p in enumerate(pieces):
        mine = floor & (owner == i)
        if mine.any() and p["area"] < 45 and np.median((h0 - around)[mine]) > 35:
            kind[mine] = BOX
    blocks = islands(solid)
    area = np.bincount(blocks.ravel())
    tops = grow(kind == BOX, 1.5)
    for g in np.unique(blocks[tops & solid]):
        mine = blocks == g
        beside = grow(mine, 4) & (kind == BOX)
        if g and area[g] * CELL * CELL / 1e4 < 14 or g and area[g] < 1.6 * beside.sum():
            v, _ = spread(h0, (kind == BOX) & grow(mine, 1.5), mine)
            h0[mine], kind[mine] = v[mine], BOX
    solid &= kind != BOX

    # walls stand on the floor beside them
    base = np.full(size, -1e9)
    for a, b in disc(5):
        base = np.maximum(base, shift(np.where(kind == FLOOR, np.maximum(h0, h1), -1e9), a, b, -1e9))
    base, _ = spread(base, solid & (base > -1e8), solid & (away(floor, 80) <= 80))
    count, wide = seen_through(solid, shots, corner)
    enough = max(12, (0 if shots is None else len(shots)) / 4500)
    through = shrink(grow(solid & (count >= enough), 1), 1) & solid
    through &= grow(shrink(through | ~solid, 1.5), 1.5)
    kind[solid] = WALL
    blocks = islands(solid)
    area = np.bincount(blocks.ravel())
    open_ = np.bincount(blocks.ravel(), through.ravel())
    holes = islands(through)
    for g in range(1, holes.max() + 1):
        mine = holes == g
        b = blocks[mine][0]
        if mine.sum() < 6:
            continue
        kind[mine] = OPENING
        if area[b] * CELL * CELL / 1e4 < 14 and open_[b] > 0.3 * area[b]:
            kind[blocks == b] = LOW
    for g in np.unique(islands(kind == LOW)):
        mine = islands(kind == LOW) == g
        beside = grow(mine, 3) & (kind == BOX)
        if g and beside.sum() > 4:  # the rest of a box we already know
            kind[mine], solid[mine] = BOX, False
            h0[mine] = np.median(h0[beside])
    base = np.round(blur(np.where(solid, base, 0), 1.5) / np.maximum(blur(solid.astype(float), 1.5), 1e-6) / 50) * 50
    deep = islands(solid & (away(~solid, 4) > 2.4) & (kind == WALL))
    for g in range(1, deep.max() + 1):  # the solid middle of a block has one flat top
        mine = deep == g
        base[mine] = np.percentile(base[mine], 15)
    solid_h = np.where(solid, base, NONE)
    h0 = np.where(solid, solid_h, h0)

    # stairs and ramps: a steady slope. Steep ones are drawn as steps.
    flat = np.where(kind == FLOOR, h0, 0)
    has = (kind == FLOOR).astype(float)
    slope, bent = np.zeros(size), np.zeros(size, bool)
    for axis in (0, 1):
        d = [shift(flat, *((k, 0) if axis == 0 else (0, k))) for k in (-3, 3)]
        w = [shift(has, *((k, 0) if axis == 0 else (0, k))) for k in (-3, 3)]
        g = (d[0] - d[1]) / (6 * CELL)
        for k in (1, 2, 3):  # a ledge also has two heights, but no steady climb between them
            one, two = [shift(flat, *((q, 0) if axis == 0 else (0, q))) for q in (-k, k)]
            bent |= (w[0] * w[1] > 0) & (np.abs((one + two) / 2 - flat) > 9 + 2 * k)
        slope += np.where((w[0] * w[1] > 0) & (np.abs(g) < 1.3), g, 0) ** 2
    slope = np.sqrt(slope)
    steep = shrink(grow((slope > 0.3) & (slope < 1.25) & (kind == FLOOR) & ~bent, 1), 1) & (kind == FLOOR)
    groups = islands(steep)
    flights = 0
    for g in range(1, groups.max() + 1):
        mine = groups == g
        if mine.sum() * CELL * CELL / 1e4 < 1.6 or np.ptp(h0[mine]) < 60:
            continue
        x, y = np.nonzero(mine)
        cut = np.s_[max(0, x.min() - 6):x.max() + 7, max(0, y.min() - 6):y.max() + 7]
        if mine.sum() < 0.8 * shrink(grow(mine[cut], 4), 4).sum() or not shrink(mine[cut], 2).any():
            continue  # full of holes or very thin: rough ground, not stairs
        table = np.stack([x, y, np.ones(len(x))], 1)
        plane = np.linalg.lstsq(table, h0[mine], rcond=None)[0]
        if np.abs(table @ plane - h0[mine]).mean() < 16:  # one straight flight: make its steps straight too
            h0[mine] = table @ plane
        kind[mine] = STAIRS
        flights += 1
    # a wide place that people shoot straight across is not a block but an open drop
    drop = solid & (blur(wide, 1.5) > max(8, (0 if shots is None else len(shots)) / 1700))
    drop = shrink(grow(drop, 4), 4) & solid
    parts = islands(drop)
    drop &= (np.bincount(parts.ravel()) * CELL * CELL / 1e4 > 4)[parts]
    drop |= solid & grow(drop, 4) & grow(floor, 3)  # no thin rim of wall between the floor and the drop
    rest = islands(solid & ~drop)
    beside = np.unique(rest[grow(drop, 1.5) & (rest > 0)])
    drop |= np.isin(rest, np.setdiff1d(beside, rest[grow(floor, 1.5) | (blocks == blocks[0, 0])]))  # the middle of a drop
    kind[drop] = DROP
    outside = blocks == blocks[0, 0]
    kind[outside & (kind == WALL) & (away(floor, 7) > 5)] = 0
    facts = {"floor_m2": round(float((kind == FLOOR).sum() * CELL ** 2 / 1e4)), "upper_m2": round(float((h1 != NONE).sum() * CELL ** 2 / 1e4)),
             "boxes": int(islands(kind == BOX).max()), "openings": int(islands(kind == OPENING).max()), "stairs": flights, "drops": int(islands(kind == DROP).max()),
             "lowest": round(float(np.percentile(h0[floor], 0.5))), "places": len(points), "matches": int(len(np.unique(series))), "shots": 0 if shots is None else len(shots)}
    return corner, kind.astype(np.uint8), np.round(h0).clip(NONE, 32000).astype(np.int16), np.round(h1).astype(np.int16), facts


def build(job):
    name, points, series, shots, out = job
    corner, kind, h0, h1, facts = shape(points, series, shots)
    part = out / f"{name}.part.npz"  # written under another name first, so a stopped run leaves no broken file
    np.savez_compressed(part, corner=corner, cell=CELL, kind=kind, h0=h0, h1=h1, facts=json.dumps(facts))
    part.replace(out / f"{name}.npz")
    return name, facts


def main():
    ap = argparse.ArgumentParser(description="Work out the real shape of every map from the hackathon data.")
    ap.add_argument("--data", type=Path, default=PROJECT / "stl-hackathon-2026-grid-starter", help="the dataset folder")
    ap.add_argument("--out", type=Path, default=PROJECT / "data" / "processed" / "maps")
    ap.add_argument("--maps", nargs="*", help="only these maps")
    args = ap.parse_args()
    files, feeds = sorted((args.data / "val-ability-supplements").glob("*.zst")), sorted((args.data / "val").glob("events_*.zst"))
    if not files or not (args.data / "meta" / "games.csv").exists():
        sys.exit(f"I can't find the ability files in {args.data}. Run this in the data folder first:\n  git sparse-checkout set val val-ability-supplements meta")
    args.out.mkdir(parents=True, exist_ok=True)
    games, began, workers = games_of(args.data), time.time(), max(1, min(6, cpu_count() - 1))
    places, shots = defaultdict(list), defaultdict(list)
    with Pool(workers) as pool:
        for text, read, todo, store in (("Reading where people stood", read_places, files, places), ("Reading who could shoot whom", read_shots, feeds, shots)):
            for i, (series, found) in enumerate(pool.imap_unordered(read, [(f, games) for f in todo], 4), 1):
                for name, v in found.items():
                    store[name].append((v, np.full(len(v), int(series))))
                if i % 50 == 0 or i == len(todo):
                    print(f"\r{text}: {i} of {len(todo)} files", end="", flush=True)
            print()
        jobs = [(m, np.concatenate([v for v, _ in p]), np.concatenate([s for _, s in p]), np.concatenate([v for v, _ in shots[m]]) if shots[m] else None, args.out)
                for m, p in sorted(places.items()) if (not args.maps or m in args.maps) and sum(len(v) for v, _ in p) > 20000]
        print(f"Building {len(jobs)} maps...")
        for name, f in pool.imap_unordered(build, jobs):
            print(f"  {name:<10} {f['places']:>7,} places from {f['matches']} series: {f['floor_m2']:,} m2 of floor, {f['upper_m2']} m2 of upper level, "
                  f"{f['stairs']} stairs, {f['boxes']} boxes, {f['openings']} openings")
    print(f"Done in {round(time.time() - began)} seconds. Saved in {args.out}")


if __name__ == "__main__":
    main()
