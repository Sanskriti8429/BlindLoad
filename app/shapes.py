"""The real shape of each map, made by core/build_maps.py.

Without those files, a simple shape is made from the squares where players were
seen: one floor with walls round it. The app says which of the two it is showing.
"""
import base64
import json
import zipfile
from pathlib import Path

import numpy as np

from core.straighten import straighten

NEAT = 3  # raise this when core/straighten.py changes, so kept maps are made again
NONE = -32000
FLOOR, BOX, WALL, LOW, OPENING, STAIRS = 1, 2, 3, 4, 5, 6


class Shapes:
    def __init__(self, folder, ground):
        self.folder, self.ground, self.kept, self.sent = Path(folder) / "maps", ground, {}, {}

    def get(self, name):
        """corner, cell size, kinds, heights, upper heights, facts. Row = game x, column = game y."""
        if name not in self.kept:
            self.kept[name] = self.load(name) or self.simple(self.ground.get(name) or [])
        return self.kept[name]

    def load(self, name):
        path = self.folder / f"{name}.npz"
        if not name.replace(" ", "").isalnum() or not path.exists():
            return None
        try:
            with np.load(path) as d:
                corner, cell, facts = d["corner"], int(d["cell"]), json.loads(str(d["facts"]))
                stamp = [NEAT, path.stat().st_mtime_ns]
                kept = self.folder / "neat" / f"{name}.npz"  # straightened once, then kept
                if kept.exists():
                    try:
                        with np.load(kept) as k:
                            if k["stamp"].tolist() == stamp:
                                return corner, cell, k["kind"], k["h0"], k["h1"], facts
                    except (OSError, ValueError, KeyError, EOFError, zipfile.BadZipFile):
                        pass  # made again below
                kind, h0, h1 = straighten(d["kind"], d["h0"], d["h1"])
            try:
                kept.parent.mkdir(exist_ok=True)
                part = kept.with_suffix(".part.npz")
                np.savez_compressed(part, kind=kind, h0=h0, h1=h1, stamp=np.array(stamp))
                part.replace(kept)
            except OSError:
                pass  # a folder that can't be written to only costs a little time
            return corner, cell, kind, h0, h1, facts
        except (OSError, ValueError, KeyError, EOFError, zipfile.BadZipFile) as e:  # for example, stopped halfway through building
            print(f"CHECK: the map file for {name} can't be read ({e}). Run core/build_maps.py again.")
            return None

    def thumb(self, name):
        """The floor in squares of 1.2 metres, counted in units of 3 metres like the simple ones."""
        shape = self.get(name)
        if not shape or not shape[5]:
            return None
        kind = shape[2]
        a, b = kind.shape[0] // 6, kind.shape[1] // 6
        floor = np.isin(kind[:a * 6, :b * 6], (FLOOR, STAIRS, OPENING, LOW)).reshape(a, 6, b, 6).mean((1, 3)) > 0.5
        return (np.argwhere(floor) * 0.4).round(1).tolist()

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
