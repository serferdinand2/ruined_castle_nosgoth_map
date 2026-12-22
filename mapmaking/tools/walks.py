"""Where bots can walk: the editor explores the floors itself, from the hints that this gives it.

The plateau is cut into blocks. Each block gets one Pylon, which holds the walking map of that block, and hints
(PylonSeed) in free spots of every room, yard and terrace in it, so that no floor is forgotten. The walking map is
for vampires too: the game starts a climb only from a spot of it (udk/README.md, "How vampires climb").
Every flat roof of the castle is the floor of a terrace or a room, so roofs need no hints of their own.
"""
import layout

BLOCK = 24             # metres, about how wide a block is; the editor's time grows much faster than the size of a block
HINTS = 3              # for every floor of a block: the editor's probe misses the floor at some spots
PROBE = 110            # units from the floor to a block's Pylon: 59 of 61 found their floor from there
HINT = 20              # units from the floor to a hint: the editor looks for the floor only a step below one. In a trial
                       # 6 of 239 hints failed at 5 to 30 units, and 207 of 410 at 55 to 150
HEIGHTS = (-14, 45)    # metres, from under the catacombs to over the tower
CLEAR = 0.3            # metres that a hint keeps from walls and things
RIM = 0.7              # metres that a hint keeps from the rim of its block: a walker that stands half outside finds nothing
WALL = 1.5             # metres that a hint on the open ground keeps from rooms and yards, because of their walls


def _clear(x, y, area, things):
    """How far a point is from the walls of its room and from anything in it; below 0 inside a thing."""
    poly = area["polygon"]
    best = min(_to_line(x, y, poly[i], poly[(i + 1) % len(poly)]) for i in range(len(poly)))
    for r in things:
        dx, dy = max(r[0] - x, x - r[2]), max(r[1] - y, y - r[3])
        best = min(best, max(dx, dy) if dx < 0 and dy < 0 else (max(dx, 0) ** 2 + max(dy, 0) ** 2) ** 0.5)
    return best


def _to_line(x, y, a, b):
    ex, ey = b[0] - a[0], b[1] - a[1]
    t = max(0, min(1, ((x - a[0]) * ex + (y - a[1]) * ey) / ((ex * ex + ey * ey) or 1)))
    return ((x - a[0] - ex * t) ** 2 + (y - a[1] - ey * t) ** 2) ** 0.5


def _apart(spots, most):
    """the freest spots first, at least 1.5 m from each other"""
    spots, taken = sorted(spots, reverse=True), []
    while spots and len(taken) < most:
        taken.append(spots[0])
        spots = [s for s in spots if (s[1] - spots[0][1]) ** 2 + (s[2] - spots[0][2]) ** 2 > 2.25]
    return taken


def _ground(data, inner, things):
    """hints on the open ground of a block, between the yards and the cliff"""
    rim, out = data["plateau"]["outline"], []
    near = [r for r, low, high in things if low < 2.5 and high > 0.1]
    for m in range(16):
        for n in range(16):
            x, y = (inner[k] + (inner[k + 2] - inner[k]) * (i + 0.5) / 16 for k, i in ((0, m), (1, n)))
            if layout.inside(rim, [x, y]) and not any(layout.inside(a["polygon"], [x, y]) for a in data["areas"]):
                free = min([_clear(x, y, {"polygon": rim}, near)] + [_clear(x, y, a, []) for a in data["areas"]])
                if free > WALL:
                    out.append((free, x, y))
    return [{"area": "ground", "pos": [round(x, 3), round(y, 3), 0]} for _, x, y in _apart(out, HINTS)]


def walks(data):
    """[{box: [x0, y0, x1, y1], seeds: [{area, pos}]}], in metres"""
    xs, ys = zip(*data["plateau"]["outline"])
    x0, y0, wide, deep = min(xs), min(ys), max(xs) - min(xs), max(ys) - min(ys)
    across, along = (max(1, round(side / BLOCK)) for side in (wide, deep))
    w, h = wide / across, deep / along
    things = [(s["rect"], s["floor"], s["floor"] + s["height"]) for s in data["solids"]]
    things += [(f["rect"], f["pos"][2], f["pos"][2] + f["height"]) for f in data["furniture"]]
    # a hint finds no ground in a flight of stairs (stone under its steps, an open floor where it comes up) or over a hole
    for link in data["links"]:
        if link["type"] == "stairs":
            things += [(q["r"], min(p[2] for p in link["points"]), q["hi"]) for q in layout.link_boxes(link)]
    for s in data["shafts"]:
        r, rim = s["rect"], 0 if s.get("rim") == 0 else layout.RIM
        things.append(([r[0] - rim, r[1] - rim, r[2] + rim, r[3] + rim], s["from"], s["to"] + 2.5))
    out = []
    for i in range(across * along):
        box = [x0 + (i % across) * w, y0 + (i // across) * h, x0 + (i % across + 1) * w, y0 + (i // across + 1) * h]
        inner = [box[0] + RIM, box[1] + RIM, box[2] - RIM, box[3] - RIM]
        seeds = _ground(data, inner, things)
        for area in data["areas"]:
            px, py = zip(*area["polygon"])
            a0, b0, a1, b1 = max(min(px), inner[0]), max(min(py), inner[1]), min(max(px), inner[2]), min(max(py), inner[3])
            if a1 - a0 < CLEAR or b1 - b0 < CLEAR:
                continue
            near = [r for r, low, high in things if low < area["floor"] + 2.5 and high > area["floor"] + 0.1
                    and r[0] < a1 and r[2] > a0 and r[1] < b1 and r[3] > b0]
            spots = [(a0 + (a1 - a0) * (m + 0.5) / 12, b0 + (b1 - b0) * (n + 0.5) / 12) for m in range(12) for n in range(12)]
            spots = [(_clear(x, y, area, near), x, y) for x, y in spots if layout.inside(area["polygon"], [x, y])]
            taken = _apart([s for s in spots if s[0] > CLEAR], HINTS)
            seeds += [{"area": area["id"], "pos": [round(x, 3), round(y, 3), area["floor"]]} for _, x, y in taken]
        if seeds:
            out.append({"box": box, "seeds": seeds})
    return out
