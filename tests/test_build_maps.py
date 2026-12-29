"""Builds a small invented map with known parts, and checks the builder finds them."""
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from core.build_maps import BOX, FLOOR, STAIRS, WALL, shape  # noqa: E402

rng = np.random.default_rng(1)


def people(x0, x1, y0, y1, z, n):
    """n people standing at random places in a rectangle. z may depend on x."""
    x, y = rng.uniform(x0, x1, n), rng.uniform(y0, y1, n)
    return np.stack([x, y, z(x) if callable(z) else np.full(n, float(z))], 1)


def test_finds_floors_stairs_boxes_and_walls():
    room = people(0, 2000, 0, 2000, 0, 60000)
    # a box of 2 x 2 m in the middle: nobody stands within 42 cm of it, a few stand on top
    beside_box = (np.abs(room[:, 0] - 1000) < 142) & (np.abs(room[:, 1] - 1000) < 142)
    # a wall 40 cm thick from one side to the middle
    beside_wall = (np.abs(room[:, 1] - 400) < 62) & (room[:, 0] < 1000)
    points = np.concatenate([room[~beside_box & ~beside_wall], people(900, 1100, 900, 1100, 150, 400),
                             people(2000, 2800, 800, 1200, lambda x: (x - 2000) * 0.5, 9000),    # stairs up 4 m
                             people(2800, 3400, 0, 2000, 400, 20000), people(1500, 2800, 1600, 2000, 400, 9000)])  # upper floor over the room
    corner, kind, low, high, facts = shape(points.astype(np.float32), rng.integers(0, 30, len(points)), None)

    def at(x, y):
        a, b = int(x // 20) - corner[0], int(y // 20) - corner[1]
        return kind[a, b], low[a, b], high[a, b]
    assert at(300, 1500)[0] == FLOOR and abs(at(300, 1500)[1]) < 10
    assert at(1000, 1000)[0] == BOX and abs(at(1000, 1000)[1] - 150) < 12
    assert at(500, 400)[0] == WALL and at(1500, 400)[0] == FLOOR
    assert at(2400, 1000)[0] == STAIRS and abs(at(2400, 1000)[1] - 200) < 25
    assert abs(at(3100, 1000)[1] - 400) < 10
    assert abs(at(1750, 1800)[1]) < 10 and abs(at(1750, 1800)[2] - 400) < 10  # two floors in one place
    # the box is as wide as it should be, give or take one square
    assert 8 <= sum(at(x, 1000)[0] == BOX for x in range(700, 1300, 20)) <= 13
