"""The words a floor plan is written in: area, way, door, stairs, window, breach, hole, solid, pillars, station, grapple, start.

A plan is a small Python file: it imports everything from here, calls these, and ends with

    save("mymap", plateau=..., radar=..., sky=..., sun=..., fog=...)       writes layout/mymap.json

tools/plan_first.py is a small example, tools/plan_castle.py a big one. Doors only need the two rooms and a place along
the wall between them; everything else is worked out. Metres; x east, y north, z up.
"""
import json
from pathlib import Path

import furnish
import layout

LAYOUTS = Path(__file__).resolve().parent.parent / "layout"

areas, links, windows, solids, shafts, spawns, pickups, grapples = [], [], [], [], [], [], [], []
by_id = {}


def area(id, name, kind, floor, height, box, **more):
    a = {"id": id, "name": name, "kind": kind, "floor": floor, "height": height}
    if isinstance(box[0], (list, tuple)):
        a["polygon"] = [list(p) for p in box]
    else:
        x0, y0, x1, y1 = box
        a["polygon"] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
    a["roof"] = kind in ("safe", "crypt")
    a["climbable"] = kind not in ("crypt", "outside")
    a.update(more)
    areas.append(a)
    by_id[id] = a


def way(id, name, kind, floor, height, width, path, **more):
    """A hall (roofed, with bends) or an alley (open to the sky)."""
    a = {"id": id, "name": name, "kind": kind, "floor": floor, "height": height, "path": path,
         "width": width, "roof": kind == "hall", "climbable": kind == "alley"}
    a.update(more)
    areas.append(a)
    h = width / 2
    if len(path) == 2:
        (ax, ay), (bx, by) = path
        x0, x1 = (ax - h, ax + h) if ax == bx else sorted((ax, bx))
        y0, y1 = (ay - h, ay + h) if ay == by else sorted((ay, by))
        by_id[id] = {"floor": floor, "polygon": [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]}
    else:
        by_id[id] = {"floor": floor, "path": path}


def sides(id):
    """Walls of an area as (axis, place, from, to, outward): axis 0 runs north-south."""
    poly = by_id[id]["polygon"]
    out = []
    for (ax, ay), (bx, by) in zip(poly, poly[1:] + poly[:1]):
        if ax == bx:
            out.append((0, ax, min(ay, by), max(ay, by), 1 if by > ay else -1))
        else:
            out.append((1, ay, min(ax, bx), max(ax, bx), -1 if bx > ax else 1))
    return out


def door(a, b, at, width=2.5, height=3.2, type="door", **more):
    """A door between two areas on the same floor; `at` is its place along the wall."""
    best = None
    for ax, p, lo, hi, out in sides(a):
        for bx, q, lo2, hi2, out2 in sides(b):
            if ax == bx and out == -out2 and (q - p) * out > 0 and lo <= at <= hi and lo2 <= at <= hi2:
                if best is None or abs(q - p) < abs(best[2] - best[1]):
                    best = (ax, p, q)
    if best is None:
        raise SystemExit(f"no wall between {a} and {b} at {at}")
    axis, p, q = best
    z = by_id[a]["floor"]
    pts = [[p, at, z], [q, at, z]] if axis == 0 else [[at, p, z], [at, q, z]]
    if z > 0:
        more.setdefault("under", "open")
    links.append({"id": f"{type}_{a}_{b}", "from": a, "to": b, "type": type, "width": width,
                  "height": height, "points": pts, **more})


def tunnel_door(a, b, start, end, width=2.5, height=3.2, **more):
    """A door to the end of a hall, given by its two points."""
    z = by_id[a]["floor"]
    links.append({"id": f"door_{a}_{b}", "from": a, "to": b, "type": "door", "width": width,
                  "height": height, "points": [[*start, z], [*end, z]], **more})


# Headroom over a staircase that climbs through rock or inside walls, where the stone over it is cut in steps: a Tyrant rides
# on the step edges and the edge of a lower cut hangs over him. 3 m stopped him on every such stair (tools/tyrant.js).
TYRANT_HEADROOM = 3.5


def stairs(a, b, points, width=2.5, height=3, **more):
    links.append({"id": f"stairs_{a}_{b}", "from": a, "to": b, "type": "stairs", "width": width,
                  "height": height, "points": points, **more})


def window(a, x, y, width=1.6, sill=1.1, height=3.0, **more):
    windows.append({"id": f"window_{a}_{sum(w['area'] == a for w in windows) + 1}", "area": a,
                    "pos": [x, y], "width": width, "sill": sill, "height": height, **more})


def breach(a, x, y, width, height):
    """A stretch of wall that has fallen out, down to the floor: vampires who climb the wall outside step in here."""
    window(a, x, y, width=width, sill=0, height=height, broken=True)


def hole(id, name, room, rect, heap=None):
    """A fallen piece of the ceiling of a room, open to the floor above; what fell lies under it."""
    top = by_id[room]["floor"] + by_id[room]["height"]
    above = min((a["floor"] for a in areas if a["floor"] >= top and "polygon" in a
                 and layout.inside(a["polygon"], [(rect[0] + rect[2]) / 2, (rect[1] + rect[3]) / 2])))
    shafts.append({"id": id, "name": name, "rect": list(rect), "from": top, "to": above, "rim": 0, "broken": True})
    if heap:
        solid("heap", "Fallen stones", heap[:4], by_id[room]["floor"], heap[4])


def solid(kind, name, rect, floor, height):
    solids.append({"id": f"{kind}_{sum(s['kind'] == kind for s in solids) + 1}", "name": name,
                   "kind": kind, "rect": list(rect), "floor": floor, "height": height})


def pillars(a, xs, ys, size=1.2, height=None):
    z, h = by_id[a]["floor"], height or by_id[a]["height"]
    for x in xs:
        for y in ys:
            solid("pillar", "Pillar", (x - size / 2, y - size / 2, x + size / 2, y + size / 2), z, h)


RACK = 0.9


def station(a, x, y, yaw):
    """One of the game's supply stations, ammo and health in one, against the wall at (x, y) and facing yaw.

    Whoever heals stands still for a while. So it is a niche: a stone pier on each side that has no wall
    of its own, and in the yards a roof, because vampires also come from above.

    The game's model is 160 units wide, 55 deep and 263 high (measured on its docks map); tools/borrow.py says
    where its middle and its back are. At RACK of that size it stays under the lowest walls and ceilings.
    """
    room, (fx, fy) = by_id[a], furnish.FRONT[yaw]
    z, (px, py) = room["floor"], (abs(fy), abs(fx))

    def box(s0, s1, far):                      # from s0 to s1 along the wall, and so far out from it
        xs, ys = (x + px * s0, x + px * s1 + fx * far), (y + py * s0, y + py * s1 + fy * far)
        return [round(v, 3) for v in (min(xs), min(ys), max(xs), max(ys))]

    pickups.append({"type": "station", "area": a, "pos": [round(x + fx * 0.39, 3), round(y + fy * 0.39, 3), z], "yaw": yaw,
                    "rect": box(-1.13, 1.13, 0.78), "height": 3.7, "size": RACK})
    ends = []
    for side in (-1, 1):
        free = layout.inside(room["polygon"], [x + px * side * 1.5 + fx * 0.1, y + py * side * 1.5 + fy * 0.1])
        ends.append(side * (1.8 if free else 1.3))
        if free:
            solid("niche", "Stone beside a station", box(*sorted((side * 1.3, side * 1.8)), 1.5), z, 2.6 if room.get("roof") else 3.75)
    if not room.get("roof"):
        solid("canopy", "Roof over a station", box(*ends, 1.9), z + 3.75, 0.25)


def grapple(a, hook, land):
    """A point for the Scout's grappling hook, and where it sets them down."""
    z = by_id[a]["floor"]
    grapples.append({"id": f"grapple_{a}", "area": a, "hook": [*hook, z + 1.7], "land": [*land, z]})


def start(team, spot, yaw, points, z=0):
    for x, y in points:
        spawns.append({"team": team, "spot": spot, "pos": [x, y, z], "yaw": yaw})


def text(plateau, radar, sky, sun, fog, furniture=None):
    """The plan as the text of a layout file. furniture: a list of its own instead of what tools/furnish.py puts into each room."""
    if furniture is None:
        furniture = furnish.furnish(layout.complete({
            "areas": areas, "links": links, "windows": windows, "solids": solids, "shafts": shafts,
            "spawns": spawns, "pickups": pickups, "grapples": grapples, "plateau": plateau}))
    parts = (("areas", areas), ("links", links), ("windows", windows), ("solids", solids),
             ("shafts", shafts), ("towers", []), ("spawns", spawns), ("pickups", pickups), ("grapples", grapples),
             ("furniture", furniture))
    body = ",\n".join(f' "{key}": [\n' + ",\n".join("  " + json.dumps(item) for item in items) + "\n ]"
                      if items else f' "{key}": []' for key, items in parts)
    head = "".join(f' "{key}": {json.dumps(value)},\n' for key, value in (("plateau", plateau), ("radar", radar), ("sky", sky), ("sun", sun), ("fog", fog)))
    return "{\n" + head + body + "\n}\n"


def save(name, **more):
    """Writes layout/<name>.json and says what is in it."""
    out = text(**more)
    (LAYOUTS / f"{name}.json").write_text(out)
    print(f"{len(areas)} areas, {len(links)} links, {len(windows)} windows, {len(solids)} solid things, "
          f"{len(json.loads(out)['furniture'])} pieces of furniture")
