"""Checks that maps come out straight without moving walls to other places."""
import numpy as np

from core.straighten import BOX, FLOOR, NONE, STAIRS, WALL, loops, neat, paint, straighten

rng = np.random.default_rng(3)


def wavy_room():
    """A 60 x 60 room whose wall edges and floor heights are a little off, like measured ones."""
    kind, h0 = np.zeros((80, 80), np.uint8), np.zeros((80, 80), np.int16)
    kind[6:74, 6:74] = WALL
    for c in range(10, 70):
        a, b = rng.integers(-1, 2, 2)
        kind[10 + a:70 + b, c] = FLOOR
    h0[:] = rng.integers(-2, 3, h0.shape)
    return kind, h0, np.full((80, 80), NONE, np.int16)


def test_edges_can_be_followed_and_painted_again():
    mask = np.zeros((20, 20), bool)
    mask[3:12, 4:15] = True
    mask[6:8, 7:9] = False
    assert (paint(loops(mask), mask.shape) == mask).all()


def test_wavy_walls_become_straight():
    kind, h0, h1 = wavy_room()
    new, height, _ = straighten(kind, h0, h1)
    floor = new == FLOOR
    rows = {tuple(np.nonzero(floor[:, c])[0][[0, -1]]) for c in range(14, 66)}
    assert len(rows) == 1  # every column starts and ends at the same row
    assert len(np.unique(height[floor])) == 1  # and the floor is level
    assert (new != kind).mean() < 0.03


def test_boxes_become_rectangles():
    kind, h0, h1 = wavy_room()
    kind[30:40, 30:42] = BOX
    kind[30, 30] = kind[39, 41] = kind[34, 42] = FLOOR
    h0[kind == BOX] = 150 + rng.integers(-3, 4, (kind == BOX).sum())
    new, height, _ = straighten(kind, h0, h1)
    x, y = np.nonzero(new == BOX)
    assert len(x) == (np.ptp(x) + 1) * (np.ptp(y) + 1) and abs(len(x) - 120) <= 12
    assert set(height[new == BOX]) == {150}


def test_stairs_get_even_steps():
    kind, h0, h1 = wavy_room()
    kind[20:50, 30:40] = STAIRS
    h0[20:50, 30:40] = np.arange(30)[:, None] * 8 + rng.integers(-5, 6, (30, 10))
    _, height, _ = straighten(kind, h0, h1)
    steps = height[20:50, 30:40]
    assert (steps == steps[:, :1]).all() and (np.diff(steps[:, 0]) >= 0).all()


def test_narrow_ways_stay_open():
    mask = np.zeros((40, 40), bool)
    mask[5:35, 5:35] = True
    mask[18:21, :] = False
    assert not neat(mask)[19, 5:35].any()
