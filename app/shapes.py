"""The real shape of each map, made by core/build_maps.py.

Without those files, a simple shape is made from the squares where players were
seen: one floor with walls round it. The app says which of the two it is showing.
"""
import base64
import json
from pathlib import Path

import numpy as np

NONE = -32000
FLOOR, BOX, WALL, LOW, OPENING, STAIRS = 1, 2, 3, 4, 5, 6


class Shapes:
    def __init__(self, folder, ground):
        self.folder, self.ground, self.kept, self.sent = Path(folder) / "maps", ground, {}, {}

    def get(self, name):
        """corner, cell size, kinds, heights, upper heights, facts. Row = game x, column = game y."""
        if name not in self.kept:
            path = self.folder / f"{name}.npz"
            if path.exists() and name.replace(" ", "").isalnum():
                with np.load(path) as d:
                    self.kept[name] = (d["corner"], int(d["cell"]), d["kind"], d["h0"], d["h1"], json.loads(str(d["facts"])))
            else:
                self.kept[name] = self.simple(self.ground.get(name) or [])
        return self.kept[name]

    @staticmethod
    def simple(cells):
        if not cells:
            return None
        x, y = np.array([c[0] for c in cells]), np.array([c[1] for c in cells])
        x0, y0 = x.min() - 2, y.min() - 2
        high = np.full((x.max() - x0 + 3, y.max() - y0 + 3), float(NONE))
        for a, b, h in cells:
            high[a - x0, b - y0] = h * 100
        floor = high != NONE
        beside = np.full(high.shape, float(NONE))
        for a in (-1, 0, 1):
            for b in (-1, 0, 1):
                beside = np.maximum(beside, np.roll(high, (a, b), (0, 1)))
        wall = ~floor & (beside != NONE)
        kind = np.where(floor, FLOOR, np.where(wall, WALL, 0))
        high = np.where(wall, beside, high)
        big = [np.repeat(np.repeat(v, 5, 0), 5, 1) for v in (kind, high)]
        return np.array([x0 * 5, y0 * 5]), 20, big[0].astype(np.uint8), big[1].astype(np.int16), np.full(big[0].shape, NONE, np.int16), None

    def send(self, name):
        if name not in self.sent:
            shape = self.get(name)
            if not shape:
                return None
            corner, cell, kind, h0, h1, facts = shape
            pack = [base64.b64encode(np.ascontiguousarray(v).tobytes()).decode() for v in (kind, h0.astype("<i2"), h1.astype("<i2"))]
            self.sent[name] = {"map": name, "w": kind.shape[1], "h": kind.shape[0], "cell": cell, "corner": [int(v) for v in corner],
                               "kind": pack[0], "h0": pack[1], "h1": pack[2], "facts": facts}
        return self.sent[name]
