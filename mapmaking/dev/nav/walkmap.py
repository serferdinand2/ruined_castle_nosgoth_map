"""The bots' walking map, read out of our own packed map (mod/castle_art_p.upk or build/slim.upk).

    from walkmap import Walk
    w = Walk("build/slim.upk"); w.under(x, y, z)     # game units: is there walking mesh at this spot?

The editor stores one walking mesh for each Pylon: corner points, then polygons. Only what is needed to ask
"can a bot (and so a climbing vampire) stand here" is read. Format notes: udk/README.md.
"""
import collections
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
from mapfile import MapFile  # noqa: E402

UNITS, UP = 64, 24000       # units in a metre, and how high the castle stands (tools/make_t3d.py)


class _Reader:
    def __init__(self, b):
        self.b, self.at = b, 0

    def take(self, fmt):
        v = struct.unpack_from("<" + fmt, self.b, self.at); self.at += struct.calcsize("<" + fmt)
        return v if len(v) > 1 else v[0]

    def words(self):
        n = self.take("i"); v = list(struct.unpack_from(f"<{n}H", self.b, self.at)); self.at += 2 * n
        return v


def polys(path):
    """[{pylon, pts: [(x, y, z)], normal, height}] of every walking mesh in the map"""
    m = MapFile(Path(path).read_bytes()); out = []
    for i, (cls, name) in enumerate(m.package.exports):
        if cls not in ("Pylon", "Pylon_K"):
            continue
        body = m.body(i); _, end = m.properties(body, 26)
        walk, = struct.unpack_from("<i", body, end + 8)           # then the mesh of walls, and in a Pylon_K the climb mesh
        r = _Reader(m.body(walk - 1)); r.take("iq2i")
        points = []
        for _ in range(r.take("i")):
            points.append(r.take("3f")); r.words()
        kinds = r.take("i"); r.at += 14 * kinds                   # the kinds of path between polygons
        for _ in range(r.take("i")):
            corners = r.words(); r.words(); r.take("3f"); normal = r.take("3f"); r.take("6fBi"); height = r.take("f")
            out.append({"pylon": name.split(".")[-1], "pts": [points[k] for k in corners], "normal": normal, "height": height})
    return out


def _inside(pts, x, y):
    sign = 0
    for i in range(len(pts)):
        (ax, ay, _), (bx, by, _) = pts[i], pts[(i + 1) % len(pts)]
        c = (bx - ax) * (y - ay) - (by - ay) * (x - ax)
        if abs(c) < 1e-6:
            continue
        if sign == 0:
            sign = 1 if c > 0 else -1
        elif (c > 0) != (sign > 0):
            return False
    return True


class Walk:
    def __init__(self, path):
        self.polys = polys(path); self.grid = collections.defaultdict(list)
        for p in self.polys:
            xs = [q[0] for q in p["pts"]]; ys = [q[1] for q in p["pts"]]
            for i in range(int(min(xs)) // 256, int(max(xs)) // 256 + 1):
                for j in range(int(min(ys)) // 256, int(max(ys)) // 256 + 1):
                    self.grid[i, j].append(p)

    def under(self, x, y, z, near=70):
        """is there walking mesh at this spot, within `near` units of that height? (game units)"""
        return any(_inside(p["pts"], x, y) and abs(sum(q[2] for q in p["pts"]) / len(p["pts"]) - z) < near for p in self.grid[int(x) // 256, int(y) // 256])

    def at(self, x, y, z, near=70):
        """the same for a spot of the layout, in metres (x east, y north, z up)"""
        return self.under(x * UNITS, -y * UNITS, z * UNITS + UP, near)
