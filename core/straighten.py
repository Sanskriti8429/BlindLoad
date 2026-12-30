"""Turns the measured map into clean building shapes.

Edges measured from where people stood are a little wavy. Real walls are straight.
This follows every edge, finds the straight lines in it, and lets each line slide by
at most a few squares until it fits. Boxes become rectangles and stairs get even steps.
Only NumPy is used."""
import numpy as np

NONE = -32000
FLOOR, BOX, WALL, LOW, OPENING, STAIRS, DROP = 1, 2, 3, 4, 5, 6, 7


def moved(a, x, y, fill):
    out = np.full_like(a, fill)
    h, w = a.shape
    out[max(0, x):h + min(0, x), max(0, y):w + min(0, y)] = a[max(0, -x):h + min(0, -x), max(0, -y):w + min(0, -y)]
    return out


def grow(mask, times):
    for _ in range(times):
        mask = mask | moved(mask, 1, 0, False) | moved(mask, -1, 0, False) | moved(mask, 0, 1, False) | moved(mask, 0, -1, False)
    return mask


def groups(mask, height=None, step=35):
    """Numbers the connected parts of a mask from 1. With heights, a step between two squares separates them."""
    label = np.zeros(mask.shape, int)
    h, w = mask.shape
    n = 0
    for start in zip(*np.nonzero(mask)):
        if label[start]:
            continue
        n += 1
        label[start] = n
        todo = [start]
        while todo:
            x, y = todo.pop()
            for a, b in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                if 0 <= a < h and 0 <= b < w and mask[a, b] and not label[a, b] and (height is None or abs(int(height[a, b]) - int(height[x, y])) < step):
                    label[a, b] = n
                    todo.append((a, b))
    return label, n


def loops(mask):
    """The edges of a mask as closed lines, with the mask on the left."""
    m = np.pad(mask, 1)
    out = {}
    def add(xs, ys, dx, dy, x0, y0):
        for x, y in zip(xs.tolist(), ys.tolist()):
            out.setdefault((x + x0 - 1, y + y0 - 1), []).append((x + x0 + dx - 1, y + y0 + dy - 1))
    inside = m[1:-1, 1:-1]
    add(*np.nonzero(inside & ~m[:-2, 1:-1]), 0, 1, 1, 1)      # edge below
    add(*np.nonzero(inside & ~m[2:, 1:-1]), 0, -1, 2, 2)      # edge above
    add(*np.nonzero(inside & ~m[1:-1, :-2]), -1, 0, 2, 1)     # edge on the left
    add(*np.nonzero(inside & ~m[1:-1, 2:]), 1, 0, 1, 2)       # edge on the right
    found = []
    while out:
        start = next(iter(out))
        line, at, came = [start], start, None
        while True:
            ways = out[at]
            if len(ways) > 1 and came is not None:  # two corners touch: turn left, so parts stay apart
                d = (at[0] - came[0], at[1] - came[1])
                ways.sort(key=lambda q: -(d[0] * (q[1] - at[1]) - d[1] * (q[0] - at[0])))
            to = ways.pop(0)
            if not ways:
                del out[at]
            came, at = at, to
            if at == start:
                break
            line.append(at)
        found.append(np.array(line, float))
    return found


def simple(line, slack):
    """Numbers of the points that matter (Douglas and Peucker's method), for a closed line."""
    n = len(line)
    far = int(np.argmax(((line - line[0]) ** 2).sum(1)))
    keep = {0, far}
    todo = [(0, far), (far, n)]
    ring = np.concatenate([line, line[:1]])
    while todo:
        a, b = todo.pop()
        if b - a < 2:
            continue
        p, d = ring[a], ring[b] - ring[a]
        size = np.hypot(*d) or 1
        rest = ring[a + 1:b] - p
        away = np.abs(rest[:, 0] * d[1] - rest[:, 1] * d[0]) / size
        k = int(np.argmax(away))
        if away[k] > slack:
            keep.add(a + 1 + k)
            todo += [(a, a + 1 + k), (a + 1 + k, b)]
    return sorted(keep)


def tidy(line, slack=2.1, axis=0.24, short=4):
    """One wavy closed line in, one line made of straight pieces out."""
    if len(line) < 14:
        return line
    marks = simple(line, slack)
    ring = np.concatenate([line, line])
    parts = []  # each part: [middle point, direction, length]
    for a, b in zip(marks, marks[1:] + [marks[0] + len(line)]):
        points = ring[a:b + 1]
        d = points[-1] - points[0]
        size = np.hypot(*d)
        if size < 0.5:
            continue
        way = np.arctan2(d[1], d[0])
        near = np.round(way / (np.pi / 2)) * (np.pi / 2)
        half = np.round(way / (np.pi / 4)) * (np.pi / 4)
        if abs(way - near) < axis or size < 5 and abs(way - near) < 0.5:
            way = near
        elif abs(way - half) < 0.12 and size > 6:
            way = half
        parts.append([points.mean(0), way, size])
    # a tiny step between two pieces that run the same way is noise: both become one line
    again = True
    while again and len(parts) > 4:
        again = False
        for i in range(len(parts)):
            p, q, r = parts[i - 1], parts[i], parts[(i + 1) % len(parts)]
            same = abs(np.angle(np.exp(1j * (p[1] - r[1])))) < 0.02
            across = np.array([-np.sin(p[1]), np.cos(p[1])])
            if same and q[2] < short and p is not r and abs((r[0] - p[0]) @ across) < 2.6:
                size = p[2] + r[2]
                parts[i - 1] = [(p[0] * p[2] + r[0] * r[2]) / size, p[1], size + q[2]]
                for j in sorted((i, (i + 1) % len(parts)), reverse=True):
                    del parts[j]
                again = True
                break
        else:
            for i in range(len(parts)):  # two pieces in a row that run the same way
                p, q = parts[i - 1], parts[i]
                if p is not q and abs(np.angle(np.exp(1j * (p[1] - q[1])))) < 0.02:
                    size = p[2] + q[2]
                    parts[i - 1] = [(p[0] * p[2] + q[0] * q[2]) / size, p[1], size]
                    del parts[i]
                    again = True
                    break
    for p in parts:  # straight walls lie exactly on the grid
        if abs(np.cos(p[1])) < 1e-6:
            p[0] = np.array([round(p[0][0]), p[0][1]])
        elif abs(np.sin(p[1])) < 1e-6:
            p[0] = np.array([p[0][0], round(p[0][1])])
    out = []
    for i in range(len(parts)):  # the corners are where the lines meet
        (p, a, s), (q, b, t) = parts[i - 1], parts[i]
        u, v = np.array([np.cos(a), np.sin(a)]), np.array([np.cos(b), np.sin(b)])
        turn = u[0] * v[1] - u[1] * v[0]
        end, begin = p + u * s / 2, q - v * t / 2
        if abs(turn) > 0.2:
            meet = p + u * (((q[0] - p[0]) * v[1] - (q[1] - p[1]) * v[0]) / turn)
            if np.hypot(*(meet - (end + begin) / 2)) < 5:
                out.append(meet)
                continue
        out += [end, begin]
    return np.array(out)


def paint(lines, shape):
    """The squares inside a set of closed lines."""
    h, w = shape
    flips = np.zeros((h, w + 1), int)
    for line in lines:
        a, b = line, np.roll(line, -1, 0)
        for (x1, y1), (x2, y2) in zip(a, b):
            if x1 == x2:
                continue
            lo, hi = sorted((x1, x2))
            rows = np.arange(max(0, int(np.ceil(lo - 0.5))), min(h, int(np.ceil(hi - 0.5))))
            if len(rows):
                y = y1 + (rows + 0.5 - x1) * (y2 - y1) / (x2 - x1)
                np.add.at(flips, (rows, np.clip(np.ceil(y - 0.5), 0, w).astype(int)), 1)
    return np.cumsum(flips, 1)[:, :w] % 2 == 1


def neat(mask, reach=3, **how):
    """A mask with straight edges. No square changes further than `reach` from where the edge was measured."""
    new = paint([tidy(line, **how) for line in loops(mask)], mask.shape)
    band = grow(mask, reach) & grow(~mask, reach)
    return np.where(band, new, mask)


def nearest(values, known, times=12):
    """Gives unknown squares the value of the closest known one."""
    values, known = values.copy(), known.copy()
    for _ in range(times):
        if known.all():
            break
        for x, y in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            there = moved(known, x, y, False) & ~known
            values[there] = moved(values, x, y, 0)[there]
            known = known | there
    return values


def rectangle(x, y):
    """The smallest rectangle round some squares: middle, half sizes and angle."""
    p = np.stack([x + 0.5, y + 0.5], 1)
    best = None
    for turn in np.radians(np.arange(0, 90, 3)):
        u = np.array([np.cos(turn), np.sin(turn)])
        a, b = p @ u, p @ np.array([-u[1], u[0]])
        a0, a1, b0, b1 = *np.quantile(a, [0.02, 0.98]), *np.quantile(b, [0.02, 0.98])
        size = (a1 - a0 + 1) * (b1 - b0 + 1) * (1 if turn < 0.01 else 1.06)  # straight ones win when it's close
        if best is None or size < best[0]:
            best = (size, turn, (a0 + a1) / 2, (b0 + b1) / 2, (a1 - a0 + 1) / 2, (b1 - b0 + 1) / 2)
    return best


def averaged(values, mask, reach):
    """The average of the masked squares in a square window round each place."""
    def window(a):
        for _ in range(2):  # sums along one direction, then the other
            total = np.cumsum(np.pad(a, ((reach + 1, reach), (0, 0))), 0)
            a = (total[2 * reach + 1:] - total[:-2 * reach - 1]).T
        return a
    return window(values * mask) / np.maximum(window(mask.astype(float)), 1e-9)


def flatten(h0, floor):
    """Floors that are level apart from small noise become exactly level. Real slopes stay."""
    even = averaged(h0.astype(float), floor, 3)
    slope = np.zeros(h0.shape)
    for x, y in ((4, 0), (0, 4)):
        a, b = moved(even, x, y, 0), moved(even, -x, -y, 0)
        ok = moved(floor, x, y, False) & moved(floor, -x, -y, False) & floor
        slope = np.maximum(slope, np.where(ok, np.abs(a - b), 0))
    calm = floor & (slope < 14)  # less than 14 cm over 1.6 metres
    out = np.where(floor, np.round(even), h0).astype(int)
    left = calm.copy()
    while left.sum() > 60:
        counts = np.bincount((even[left] // 5 + 4000).astype(int))
        counts = counts + np.pad(counts, (1, 0))[:-1] + np.pad(counts, (0, 1))[1:]
        middle = (np.argmax(counts) - 4000 + 0.5) * 5
        part = left & (np.abs(even - middle) <= 11)
        if not part.any():
            break
        label, n = groups(part)
        size = np.bincount(label.ravel(), minlength=n + 1)
        total = np.bincount(label.ravel(), even.ravel() * (label.ravel() > 0), minlength=n + 1)
        flat = (np.round(total / np.maximum(size, 1) / 5) * 5)[label]
        big = (size >= 60)[label] & part
        out[big] = flat[big]
        left &= ~part
    return out


def straighten(kind, h0, h1):
    """Returns cleaned copies of the three layers of a map."""
    kind, h0, h1 = kind.copy(), h0.astype(int), h1.astype(int)
    shape = kind.shape
    ground = np.isin(kind, (FLOOR, STAIRS, BOX))
    solid = np.isin(kind, (WALL, LOW, OPENING))

    # ---- walls
    new = neat(solid)
    walk = ~solid & (kind > 0)
    lost = new & walk  # floor that would disappear under a wall: never close a narrow way
    core = walk & ~grow(~walk, 2)
    lost &= grow(core, 5)
    new = np.where(new & walk & ~lost, solid, new)
    gone, come = solid & ~new, new & ~solid
    near_kind = nearest(np.where(ground, FLOOR, 0), ground)
    near_height = nearest(np.where(ground, h0, 0), np.isin(kind, (FLOOR, STAIRS)) | (kind == DROP))
    gone &= near_kind > 0
    wall_kind, wall_height = nearest(np.where(solid, kind, 0), solid), nearest(np.where(solid, h0, 0), solid)
    kind[gone], h0[gone] = FLOOR, near_height[gone]
    kind[come], h0[come] = wall_kind[come], wall_height[come]
    label, n = groups(np.isin(kind, (WALL, LOW, OPENING)))
    crumbs = (np.bincount(label.ravel(), minlength=n + 1) < 10)[label] & (label > 0)
    kind[crumbs], h0[crumbs] = FLOOR, near_height[crumbs]
    ground = np.isin(kind, (FLOOR, STAIRS, BOX))
    rim = (kind == 0) & grow(ground, 4)  # the outer wall follows the floor
    kind[rim], h0[rim] = WALL, nearest(np.where(ground, h0, 0), ground)[rim]

    # ---- boxes
    boxes = kind == BOX
    label, n = groups(boxes, h0)
    for k in range(1, n + 1):
        x, y = np.nonzero(label == k)
        height = int(round(np.median(h0[x, y]) / 5) * 5)
        if len(x) < 8:  # crumbs belong to what is around them
            continue
        size, turn, a, b, ra, rb = rectangle(x, y)
        if len(x) > 0.70 * size and len(x) < 1200:
            X, Y = np.meshgrid(np.arange(x.min() - 4, x.max() + 5), np.arange(y.min() - 4, y.max() + 5), indexing="ij")
            ok = (X >= 0) & (Y >= 0) & (X < shape[0]) & (Y < shape[1])
            X, Y = X[ok], Y[ok]
            u, v = (X + 0.5) * np.cos(turn) + (Y + 0.5) * np.sin(turn), -(X + 0.5) * np.sin(turn) + (Y + 0.5) * np.cos(turn)
            fits = (np.abs(u - a) <= round(ra * 2) / 2 + 0.01) & (np.abs(v - b) <= round(rb * 2) / 2 + 0.01)
            X, Y = X[fits], Y[fits]
            mine = np.isin(kind[X, Y], (FLOOR, BOX)) & np.isin(label[X, Y], (0, k))
            kind[x, y], h0[x, y] = FLOOR, near_height[x, y]
            kind[X[mine], Y[mine]], h0[X[mine], Y[mine]] = BOX, height
        else:  # not a rectangle: keep its form, with straight sides
            part = label == k
            clean = neat(part) & np.isin(kind, (FLOOR, BOX)) & np.isin(label, (0, k))
            kind[x, y], h0[x, y] = FLOOR, near_height[x, y]
            kind[clean], h0[clean] = BOX, height
    label, n = groups(kind == BOX)
    small = np.bincount(label.ravel(), minlength=n + 1) < 8
    small[0] = False
    crumbs = small[label]
    kind[crumbs], h0[crumbs] = FLOOR, near_height[crumbs]

    # ---- stairs: an even slope gives straight steps
    label, n = groups(kind == STAIRS)
    for k in range(1, n + 1):
        x, y = np.nonzero(label == k)
        if len(x) < 25:
            kind[x, y] = FLOOR
            continue
        A = np.stack([x, y, np.ones(len(x))], 1).astype(float)
        z = h0[x, y].astype(float)
        fit = np.linalg.lstsq(A, z, rcond=None)[0]
        for a, b in ((fit[0], 0), (0, fit[1])):  # steps along the grid when they nearly are
            if np.hypot(a - fit[0], b - fit[1]) < 0.30 * np.hypot(fit[0], fit[1]):
                line = x if a else y
                fit = np.zeros(3)
                fit[0 if a else 1], fit[2] = np.polyfit(line, z, 1)
                break
        flat = A @ fit
        if np.abs(flat - z).mean() < 14:
            h0[x, y] = np.clip(np.round(flat), z.min(), z.max()).astype(int)

    # ---- level floors
    h0 = np.where(kind == FLOOR, flatten(h0, kind == FLOOR), h0)

    # ---- upper floors
    up = h1 != NONE
    if up.any():
        label, n = groups(up, h1)
        keep, height = np.zeros(shape, bool), np.full(shape, NONE)
        for k in range(1, n + 1):
            part = label == k
            if part.sum() < 40:
                continue
            clean = neat(part) & ~(up & ~part)
            clean &= (kind != 0)
            level = nearest(np.where(part, h1, 0), part)
            height[clean], keep = level[clean], keep | clean
        h1 = np.where(keep, height, NONE)
    return kind, np.clip(h0, -32000, 32000).astype(np.int16), h1.astype(np.int16)
