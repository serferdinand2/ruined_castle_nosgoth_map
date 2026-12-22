#!/usr/bin/env python3
"""Climbing: the castle's climb panels, written into the finished map.

    python3 tools/climb.py <map.upk> <out.upk> <climb.json> <units in a metre> <units up>

A vampire of the game does not climb a wall, it climbs a "climb panel": an upright sheet that stands in the wall's
face and says "from this foot up to this top". The game's maps keep them in a third mesh of their Pylon_K, next to
the mesh bots walk on and the mesh of the walls around it. The editor we build with knows Pylon and two meshes only,
so this tool adds the third: tools/game_climb.js finds the panels in the castle's stone, and each goes into every
Pylon whose area it touches, because the game asks only the Pylon a climber is in.

What the game wants, found by trying (udk/README.md has the story):
  * a sheet faces INTO the wall, away from the climber; one that faces the climber is not seen at all
  * it may stand up to 14 units in front of the face a climber touches or 40 behind it; where a plinth or a ledge
    stands out from the wall, that face is in front of the stone, so a sheet stands a little in front of the stone too
  * it must reach the top of the wall: one that ends below it leads nowhere, one that ends a little over it works
  * the third mesh is read only from a map that says it is of the game's own make (licensee version 7)
"""
import json
import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import upk  # noqa: E402
from mapfile import MapFile  # noqa: E402

STATE = 26              # a Pylon's properties begin behind the state of its script and its number
FRONT = 10              # units a sheet stands in front of the stone
OVER = 4                # units over the floor and over the top: where the game's own sheets begin and end
REACH = 128             # a sheet this near a Pylon's area belongs to it too: a climber stands in front of it
AHEAD, BEHIND = 200, 15     # the box around a sheet, the way it faces and the other way, as the editor's wall meshes have it
EDGE = 15               # and the box around a whole mesh, wider than its corner points by this
HEIGHT = 200.0
MAKE, MAKE_AT = 7, 6    # the game's licensee version, and where a map says its own
ONE = (1.0, 0, 0, 0, 0, 1.0, 0, 0, 0, 0, 1.0, 0, 0, 0, 0, 1.0)


def sheet(panel, scale, up):
    """A panel of tools/game_climb.js in the game's units: its four corners (top, foot, foot, top) and the way it faces."""
    out = (panel["out"][0], -panel["out"][1])                   # north in the layout is -y in the game
    face = (-out[0], -out[1])
    a, b = ([p[0] * scale - face[0] * FRONT, -p[1] * scale - face[1] * FRONT] for p in (panel["a"], panel["b"]))
    if (b[1] - a[1]) * face[0] - (b[0] - a[0]) * face[1] < 0:    # the corners turn so that the sheet faces `face`
        a, b = b, a
    low, high = (float(panel[k] * scale + up + OVER) for k in ("foot", "top"))
    return [(a[0], a[1], high), (a[0], a[1], low), (b[0], b[1], low), (b[0], b[1], high)], (float(face[0]), float(face[1]), 0.0)


def mesh(head, sheets):
    """A navigation mesh of upright sheets, written as the editor writes the mesh of walls around a Pylon's area."""
    words = lambda v: struct.pack(f"<i{len(v)}H", len(v), *v)                                 # noqa: E731
    points = [(p, k) for k, (corners, _) in enumerate(sheets) for p in corners]
    out = head + struct.pack("<i", len(points)) + b"".join(struct.pack("<3f", *p) + words([k]) for p, k in points)
    out += struct.pack("<2i", 0, len(sheets))                                                 # no paths between sheets
    for k, (corners, face) in enumerate(sheets):
        lo = [min(c[i] for c in corners) for i in range(3)]; hi = [max(c[i] for c in corners) for i in range(3)]
        for i in range(3):
            lo[i] = min(lo[i], lo[i] - BEHIND * face[i], lo[i] + AHEAD * face[i]); hi[i] = max(hi[i], hi[i] - BEHIND * face[i], hi[i] + AHEAD * face[i])
        centre = [sum(c[i] for c in corners) / 4 for i in range(3)]
        out += words(range(4 * k, 4 * k + 4)) + words([]) + struct.pack("<12fBif", *centre, *face, *lo, *hi, 1, 0, HEIGHT)
    lo = [min(p[i] for p, _ in points) - EDGE for i in range(3)]; hi = [max(p[i] for p, _ in points) + EDGE for i in range(3)]
    return out + struct.pack("<32fi6fB", *ONE, *ONE, 0, *lo, *hi, 1)


def area(body):
    """The ground a navigation mesh covers: x0, y0, x1, y1 around its corner points; None if it covers nothing."""
    count, = struct.unpack_from("<i", body, 20)
    at, xs, ys = 24, [], []
    for _ in range(count):
        x, y, _, owners = struct.unpack_from("<3fi", body, at)
        xs.append(x); ys.append(y); at += 16 + 2 * owners
    return (min(xs), min(ys), max(xs), max(ys)) if xs else None


def build(data, panels, scale, up):
    """The map with the panels in it, and how many went where."""
    m = MapFile(data); ex = m.package.exports
    if any(cls == "Pylon_K" for cls, _ in ex):
        raise ValueError("this map has climb panels already: start from the one without")
    sheets = [sheet(p, scale, up) for p in panels]
    spans = [(min(c[0] for c in s[0]), min(c[1] for c in s[0]), max(c[0] for c in s[0]), max(c[1] for c in s[0])) for s in sheets]
    pylons = [i for i, (cls, _) in enumerate(ex) if cls == "Pylon"]
    report = {"panels": len(panels), "placed": 0, "pylons": 0, "of": len(pylons)}
    turned = []
    for i in pylons:
        body = m.body(i); found, end = m.properties(body, STATE)
        walk, walls = struct.unpack("<2i", body[end + 8:])
        ground = m.body(walk - 1); covers = area(ground)
        if not covers:          # a block without ground, such as a corner of the cliff: nobody stands there to climb
            continue
        x0, y0, x1, y1 = covers
        mine = [s for s, (a0, b0, a1, b1) in zip(sheets, spans) if a1 >= x0 - REACH and a0 <= x1 + REACH and b1 >= y0 - REACH and b0 <= y1 + REACH]
        if not mine:
            continue
        cls, _, _, _, _, _, _, flags = struct.unpack_from("<6i2I", data, m.package.places[walk - 1][2])
        ref = m.add(cls, i + 1, f"NavigationMeshBase_{50000 + i}", mesh(struct.pack("<i", m.number()) + ground[4:20], mine), flags=flags)
        m.change(i, body[:end] + m.prop("bCreateClimbMesh", "BoolProperty", True) + body[end:] + struct.pack("<i", ref))
        turned.append(i); report["placed"] += len(mine); report["pylons"] += 1
    if not turned:
        return data, report
    kind = m.use("Core", "Class", "BCMPGame.Pylon_K")
    out = bytearray(m.write()); places = upk.Package(bytes(out)).places
    for i in turned:
        struct.pack_into("<i", out, places[i][2], kind)
    struct.pack_into("<H", out, MAKE_AT, MAKE)
    return bytes(out), report


def main(argv):
    if len(argv) != 5:
        sys.exit(__doc__)
    panels = json.loads(Path(argv[2]).read_text())
    data, report = build(Path(argv[0]).read_bytes(), panels, int(argv[3]), int(argv[4]))
    Path(argv[1]).write_bytes(data)
    print(f"{report['panels']} climb panels, in {report['pylons']} of the {report['of']} areas bots walk in ({report['placed']} copies)")


if __name__ == "__main__":
    main(sys.argv[1:])
