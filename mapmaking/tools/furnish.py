"""Furniture for the castle: what stands in which room, and a place for each piece.

furnish(plan) returns the `furniture` list for castle.json. A room's list below says
what it gets and where: along a wall, in a corner, in rows (evenly along the two long
walls), as pews or in the middle. Doors, stairs, windows, stations and start points stay clear,
and there is always a way past. The same plan always gives the same furniture.
"""
import random

import layout

# model: width (along the wall), depth, height
SIZE = {
    "altar": (1.9, 0.66, 1.1), "anvil": (0.7, 0.7, 0.87), "barrel": (0.7, 0.7, 0.96), "barrelBroken": (0.75, 0.88, 0.36),
    "barrelDark": (0.74, 0.74, 0.92), "barrelOld": (0.74, 0.74, 0.92), "barrelWine": (0.75, 0.76, 0.87),
    "bed": (1.5, 2.05, 1.53), "bench": (2.4, 0.36, 0.46), "benchOld": (1.17, 0.5, 0.89), "bookshelf": (2.01, 0.54, 2.6),
    "bookshelfOld": (1.38, 0.58, 2.06), "bust": (0.6, 0.6, 1.9), "cabinet": (1.72, 1.1, 2.36), "candelabra": (0.78, 0.46, 1.6),
    "cannon": (1.23, 2.3, 0.78), "cart": (2.6, 1.72, 0.97), "cauldron": (1.07, 1.06, 1.33), "chair": (0.69, 0.66, 2.27),
    "chest": (1.1, 0.6, 0.71), "coffin": (2.2, 0.92, 0.54), "column": (2.47, 0.98, 0.67), "commode": (1.2, 0.58, 1.21),
    "crate": (0.81, 0.81, 0.81), "crateLong": (0.53, 1.16, 0.46), "crateSmall": (0.82, 0.41, 0.35), "deadTrunk": (0.61, 0.54, 4.0),
    "firePit": (1.45, 1.43, 0.39), "gothicStatue": (1.47, 1.56, 1.74), "grave1": (1.22, 0.97, 1.06), "grave2": (1.15, 1.02, 1.49),
    "grave3": (1.23, 0.94, 1.52), "lowTable": (1.44, 1.44, 0.56), "pew": (2.43, 0.45, 1.19), "rack": (2.7, 0.94, 1.1),
    "rock1": (1.79, 2.69, 1.18), "rock3": (1.69, 1.66, 0.88), "rock4": (1.7, 1.57, 1.41), "rubble1": (1.56, 1.56, 0.63),
    "rubble2": (1.52, 1.58, 0.61), "rubble3": (1.64, 1.39, 0.53), "sack": (0.5, 0.43, 0.59), "sarcophagus": (2.31, 1.01, 1.08),
    "statue": (0.95, 0.87, 2.59), "statueKnight": (1.0, 0.92, 2.72), "table": (2.8, 0.96, 0.8), "tableLow": (1.8, 0.66, 0.55),
    "throne": (1.1, 0.92, 2.6), "weaponRack": (1.8, 0.47, 2.34), "well": (2.52, 2.27, 3.0),
}
# several pieces that belong together: model, place across and along, turned by; seen from its front
GROUP = {
    "dining": [("table", 0, 0, 0), ("bench", 0, 0.95, 0), ("bench", 0, -0.95, 180)],
    "study": [("table", 0, 0, 0), ("chair", 0.3, -0.95, 0)],
    "council": [("table", 0, 0, 0), ("chair", -0.75, -0.95, 0), ("chair", 0.75, -0.95, 0), ("chair", -0.75, 0.95, 180),
                ("chair", 0.75, 0.95, 180)],
    "parlour": [("lowTable", 0, 0, 0), ("chair", -1.25, 0, 90), ("chair", 1.25, 0, -90)],
    "barrels": [("barrelOld", -0.4, 0, 0), ("barrelDark", 0.4, 0.05, 40)],
    "wines": [("barrelWine", -0.8, 0, 0), ("barrelWine", 0, 0, 30), ("barrelWine", 0.8, 0, 70)],
    "crates": [("crate", -0.45, 0, 5), ("crate", 0.45, 0, 0)],
}
WALL, CORNER, ROWS, MIDDLE, PEWS = "wall", "corner", "rows", "middle", "pews"
ROOMS = {
    "gate_passage": [(CORNER, "barrelOld", 1), (WALL, "crates", 1)],
    "guard_room": [(WALL, "weaponRack", 2), (MIDDLE, "dining", 1), (CORNER, "barrel", 1), (WALL, "chest", 1),
        (WALL, "crateLong", 1)],
    "armoury": [(WALL, "weaponRack", 4), (MIDDLE, "cannon", 1), (WALL, "crates", 1), (WALL, "chest", 1)],
    "smithy": [(MIDDLE, "anvil", 2), (MIDDLE, "cauldron", 1), (WALL, "weaponRack", 1), (WALL, "barrels", 2),
        (WALL, "crateLong", 2)],
    "stables": [(MIDDLE, "cart", 1), (WALL, "sack", 5), (WALL, "barrels", 1), (WALL, "crates", 2)],
    "entrance_hall": [(ROWS, "statueKnight", 4), (CORNER, "candelabra", 2), (MIDDLE, "lowTable", 1),
        (MIDDLE, "candelabra", 4), (WALL, "chair", 4), (WALL, "commode", 2), (WALL, "cabinet", 1)],
    "kitchen": [(MIDDLE, "dining", 2), (MIDDLE, "cauldron", 1), (WALL, "cabinet", 1), (WALL, "barrels", 2),
        (WALL, "sack", 3), (WALL, "crates", 1)],
    "wine_store": [(WALL, "wines", 4), (WALL, "crateLong", 2), (MIDDLE, "tableLow", 1), (WALL, "barrels", 1)],
    "servants_hall": [(MIDDLE, "dining", 2), (WALL, "benchOld", 2), (WALL, "commode", 1), (WALL, "sack", 2)],
    "trophy_room": [(MIDDLE, "gothicStatue", 1), (ROWS, "bust", 4), (WALL, "weaponRack", 1), (WALL, "chest", 2),
        (MIDDLE, "lowTable", 1), (WALL, "cabinet", 1), (WALL, "chair", 2)],
    "chapel": [(ROWS, "statue", 4), (CORNER, "candelabra", 2), (PEWS, "pew", 20)],
    "organ_loft": [(WALL, "pew", 1), (CORNER, "candelabra", 1)],
    "sacristy": [(WALL, "cabinet", 1), (WALL, "commode", 1), (WALL, "chest", 1), (MIDDLE, "parlour", 1),
        (CORNER, "candelabra", 1)],
    "barracks": [(WALL, "weaponRack", 2), (MIDDLE, "dining", 2), (WALL, "crateLong", 3), (WALL, "barrels", 1)],
    "barracks_loft": [(WALL, "bed", 4), (WALL, "crateSmall", 4), (WALL, "weaponRack", 1)],
    "infirmary": [(MIDDLE, "rack", 1), (WALL, "tableLow", 3), (WALL, "cabinet", 1), (WALL, "coffin", 1),
        (WALL, "barrelBroken", 1)],
    "tower_base": [(WALL, "crates", 1), (WALL, "barrels", 1), (WALL, "weaponRack", 1)],
    "tower_study": [(WALL, "bookshelf", 2), (MIDDLE, "study", 1), (WALL, "chest", 1)],
    "alchemist": [(MIDDLE, "cauldron", 1), (WALL, "bookshelfOld", 2), (WALL, "tableLow", 1), (WALL, "barrelDark", 2)],
    "clock_room": [(WALL, "crates", 2), (WALL, "chest", 1), (WALL, "commode", 1)],
    "bell_room": [(WALL, "crateLong", 2), (WALL, "sack", 2)],
    "refectory": [(MIDDLE, "dining", 2), (WALL, "cabinet", 1), (WALL, "barrels", 1)],
    "dormitory": [(WALL, "bed", 4), (WALL, "commode", 2), (WALL, "chest", 1)],
    "scriptorium": [(WALL, "bookshelf", 3), (MIDDLE, "study", 2), (WALL, "bookshelfOld", 2)],
    "long_gallery": [(ROWS, "bust", 8), (MIDDLE, "lowTable", 1), (WALL, "commode", 2)],
    "mausoleum": [(MIDDLE, "sarcophagus", 2), (ROWS, "statue", 4), (WALL, "coffin", 2)],
    "torture_chamber": [(MIDDLE, "rack", 2), (WALL, "weaponRack", 1), (WALL, "coffin", 2), (WALL, "barrelBroken", 1),
        (MIDDLE, "cauldron", 1), (WALL, "chair", 1), (WALL, "tableLow", 2)],
    "gatehouse": [(WALL, "weaponRack", 3), (WALL, "crates", 2), (WALL, "barrels", 2), (MIDDLE, "dining", 2),
        (WALL, "chest", 1), (WALL, "crateLong", 2)],
    "portcullis_room": [(WALL, "crates", 2), (WALL, "weaponRack", 1), (MIDDLE, "cauldron", 2), (WALL, "barrels", 2),
        (WALL, "chest", 1)],
    "great_hall": [(MIDDLE, "dining", 9), (ROWS, "statueKnight", 4), (CORNER, "candelabra", 2), (MIDDLE, "candelabra", 4),
        (WALL, "commode", 2), (WALL, "barrels", 2), (WALL, "bench", 4), (WALL, "cabinet", 1)],
    "hall_gallery": [(WALL, "bust", 8), (WALL, "chair", 4), (WALL, "commode", 2)],
    "council_chamber": [(MIDDLE, "council", 2), (WALL, "bookshelf", 1), (WALL, "cabinet", 1), (WALL, "chest", 1)],
    "solar": [(WALL, "bed", 1), (WALL, "cabinet", 1), (WALL, "commode", 1), (MIDDLE, "parlour", 1), (WALL, "chest", 1)],
    "red_chamber": [(WALL, "bed", 2), (WALL, "cabinet", 1), (WALL, "commode", 2), (MIDDLE, "parlour", 1),
        (CORNER, "candelabra", 2)],
    "red_room": [(MIDDLE, "coffin", 2), (WALL, "commode", 1), (CORNER, "candelabra", 3), (WALL, "chair", 2)],
    "library": [(WALL, "bookshelf", 6), (MIDDLE, "study", 2)],
    "throne_room": [(ROWS, "statueKnight", 10), (CORNER, "candelabra", 3), (MIDDLE, "candelabra", 6),
        (MIDDLE, "sarcophagus", 2), (WALL, "chair", 6), (WALL, "coffin", 3), (WALL, "chest", 2), (WALL, "cabinet", 2)],
    "bone_hall": [(WALL, "coffin", 6), (WALL, "sarcophagus", 1), (MIDDLE, "sarcophagus", 3), (MIDDLE, "column", 1),
        (WALL, "rubble2", 2), (CORNER, "candelabra", 2), (WALL, "chest", 1)],
    "burial_hall": [(WALL, "coffin", 4), (ROWS, "statue", 2), (MIDDLE, "coffin", 3), (WALL, "rubble3", 2),
        (CORNER, "candelabra", 2)],
    "flooded_crypt": [(WALL, "coffin", 7), (MIDDLE, "column", 2), (WALL, "rubble1", 2), (MIDDLE, "sarcophagus", 1),
        (WALL, "barrelBroken", 2), (MIDDLE, "statue", 1)],
    "kings_tomb": [(ROWS, "statueKnight", 6), (WALL, "chest", 4), (MIDDLE, "candelabra", 4), (WALL, "coffin", 4),
        (MIDDLE, "column", 1)],
    "wine_cellar": [(WALL, "wines", 5), (WALL, "crateLong", 2), (WALL, "barrelBroken", 1)],
    "plague_pit": [(WALL, "coffin", 6), (MIDDLE, "cart", 1), (MIDDLE, "coffin", 3), (WALL, "sack", 4),
        (WALL, "barrelBroken", 2), (MIDDLE, "rubble1", 1)],
    "vault": [(WALL, "chest", 5), (WALL, "crates", 2), (WALL, "coffin", 1)],
    "courtyard": [(MIDDLE, "cart", 3), (MIDDLE, "rubble1", 2), (MIDDLE, "column", 2), (WALL, "crates", 4),
        (WALL, "barrels", 2), (MIDDLE, "firePit", 2), (MIDDLE, "statue", 4), (MIDDLE, "cannon", 2),
        (MIDDLE, "rubble3", 3), (MIDDLE, "deadTrunk", 2), (WALL, "benchOld", 3), (WALL, "sack", 3)],
    "inner_court": [(MIDDLE, "well", 1), (MIDDLE, "statue", 4), (MIDDLE, "rubble2", 2), (MIDDLE, "cart", 1),
        (WALL, "barrels", 2), (MIDDLE, "deadTrunk", 2), (MIDDLE, "firePit", 1), (MIDDLE, "column", 2),
        (MIDDLE, "rubble1", 2), (WALL, "benchOld", 4), (WALL, "crates", 2)],
    "priory_garden": [(MIDDLE, "statue", 3), (MIDDLE, "rock1", 2), (MIDDLE, "rock3", 2), (MIDDLE, "deadTrunk", 4),
        (MIDDLE, "rock4", 2), (MIDDLE, "grave2", 3), (WALL, "benchOld", 3)],
    "stable_yard": [(MIDDLE, "cart", 2), (WALL, "sack", 4), (WALL, "barrels", 2), (MIDDLE, "firePit", 1),
        (WALL, "crates", 3), (WALL, "benchOld", 2), (MIDDLE, "rubble2", 2), (MIDDLE, "crateLong", 2)],
    "graveyard": [(MIDDLE, "grave1", 6), (MIDDLE, "grave2", 6), (MIDDLE, "grave3", 6), (MIDDLE, "statue", 2),
        (MIDDLE, "coffin", 2), (MIDDLE, "sarcophagus", 1), (MIDDLE, "deadTrunk", 2)],
    "gallows_yard": [(MIDDLE, "cart", 2), (MIDDLE, "rubble3", 2), (WALL, "barrels", 2), (MIDDLE, "rock4", 2),
        (MIDDLE, "rack", 1), (MIDDLE, "column", 2), (MIDDLE, "deadTrunk", 2), (MIDDLE, "firePit", 1),
        (WALL, "benchOld", 3), (WALL, "crates", 2), (WALL, "coffin", 4)],
    "ruined_hall": [(MIDDLE, "column", 3), (MIDDLE, "rubble1", 2), (MIDDLE, "rubble2", 2), (MIDDLE, "statue", 1),
        (MIDDLE, "dining", 1), (WALL, "barrelBroken", 2), (WALL, "rubble3", 2)],
    "gate_terrace_west": [(MIDDLE, "cannon", 2), (CORNER, "crate", 1), (WALL, "barrels", 1), (WALL, "crateLong", 1)],
    "gate_terrace_east": [(MIDDLE, "cannon", 2), (CORNER, "crate", 1), (WALL, "barrels", 1), (WALL, "crateLong", 1)],
    "sacristy_terrace": [(MIDDLE, "statue", 1), (CORNER, "barrelBroken", 1), (WALL, "benchOld", 1), (MIDDLE, "grave2", 1),
        (WALL, "crateLong", 1)],
    "east_terrace": [(MIDDLE, "cannon", 2), (CORNER, "crate", 1), (WALL, "barrels", 1), (WALL, "crateLong", 1)],
    "west_terrace": [(MIDDLE, "statue", 3), (WALL, "benchOld", 2), (MIDDLE, "rubble2", 1), (CORNER, "candelabra", 1)],
    "east_roof": [(MIDDLE, "cannon", 2), (WALL, "crates", 2), (WALL, "barrels", 1), (MIDDLE, "firePit", 1),
        (WALL, "weaponRack", 1)],
}
FRONT = {90: (0, 1), 270: (0, -1), 0: (1, 0), 180: (-1, 0)}


def _around(x, y, half_x, half_y):
    return [x - half_x, y - half_y, x + half_x, y + half_y]


def _parts(model):
    return GROUP.get(model, [(model, 0, 0, 0)])


def _lay(model, x, y, yaw):
    """The pieces of a model or group as (model, x, y, yaw, rect)."""
    fx, fy = FRONT[yaw % 360]
    out = []
    for name, across, along, turn in _parts(model):
        px, py = x + fx * along + fy * across, y + fy * along - fx * across
        w, d, _ = SIZE[name]
        if turn % 90:                          # askew: its box still lies along the walls
            w = d = max(w, d)
        turned = (yaw + turn) % 360
        wide = round(turned / 90) % 2 == 1     # faces north or south
        out.append((name, px, py, turned, _around(px, py, (w if wide else d) / 2, (d if wide else w) / 2)))
    return out


class _Room:
    def __init__(self, plan, area):
        self.area, self.floor = area, area["floor"]
        self.boxes = layout.rects(area["polygon"])
        self.taken = []                        # rect, lowest height, how much room around it
        lo, hi = self.floor, self.floor + 2.2
        for link in plan["links"]:
            for x in layout.landings(link):
                if x["lo"] < hi and x["hi"] > lo:
                    self.keep(x["r"], 0.25)
            if not link["covered"]:
                for x in layout.link_boxes(link):
                    if x["lo"] < hi and x["hi"] > lo:
                        self.keep(x["r"], 0.35)
        for solid in plan["solids"]:
            if solid["floor"] < hi and solid["floor"] + solid["height"] > lo:
                self.keep(solid["rect"], 0.5, gap=0.9)
        for shaft in plan["shafts"]:
            self.keep(shaft["rect"], 1.2)
        for thing in plan["spawns"]:
            if abs(thing["pos"][2] - lo) < 1:
                self.keep(_around(*thing["pos"][:2], 1.0, 1.0), 0)
        for thing in plan["pickups"]:
            if abs(thing["pos"][2] - lo) < 1:  # the way to a station stays clear
                (fx, fy), r = FRONT[thing["yaw"]], thing["rect"]
                self.keep([r[0] + min(fx, 0) * 2.5, r[1] + min(fy, 0) * 2.5, r[2] + max(fx, 0) * 2.5, r[3] + max(fy, 0) * 2.5], 0.1)
        for point in plan["grapples"]:
            if abs(point["land"][2] - lo) < 1:
                self.keep(_around(*point["land"][:2], 1.4, 1.4), 0)
        for window in plan["windows"]:
            if window["area"] == area["id"]:
                half = window["width"] / 2 + 0.3
                self.keep(_around(*window["pos"], half, half), 0.4, above=window["sill"])

    def keep(self, rect, room, above=0.0, gap=None):
        self.taken.append((rect, above, room, room if gap is None else gap))

    def free(self, parts, space):
        for name, _, _, _, r in parts:
            if not any(b[0] - 1e-6 <= r[0] and b[1] - 1e-6 <= r[1] and r[2] <= b[2] + 1e-6 and r[3] <= b[3] + 1e-6
                       for b in self.boxes):
                return False
            for rect, above, room, gap in self.taken:
                if SIZE[name][2] > above and layout._apart(r, rect) < (max(gap, space) if space else room) - 1e-6:
                    return False
        return True


def _walls(area):
    """(yaw to face into the room, fixed place, from, to) for the four sides of each box."""
    out = []
    for x0, y0, x1, y1 in layout.rects(area["polygon"]):
        out += [(90, y0, x0, x1), (270, y1, x0, x1), (0, x0, y0, y1), (180, x1, y0, y1)]
    return out


def _at_wall(side, along, depth):
    yaw, at, _, _ = side
    sign = 1 if yaw in (90, 0) else -1
    return (along, at + sign * (depth / 2 + 0.06)) if yaw in (90, 270) else (at + sign * (depth / 2 + 0.06), along)


def _extent(model):
    boxes = [p[4] for p in _lay(model, 0, 0, 90)]
    return [min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes)]


def furnish(plan):
    out, counts = [], {}
    for area in plan["areas"]:
        wanted = ROOMS.get(area["id"])
        if not wanted:
            continue
        room, rng = _Room(plan, area), random.Random(area["id"])

        def put(parts, reserve, gap):
            for name, x, y, yaw, rect in parts:
                counts[name] = counts.get(name, 0) + 1
                out.append({"id": f"piece_{name.lower()}_{counts[name]}", "model": name, "area": area["id"],
                            "pos": [round(x, 3), round(y, 3), room.floor], "yaw": yaw % 360,
                            "rect": [round(v, 3) for v in rect], "height": SIZE[name][2]})
                room.keep(rect, 0.1, gap=gap)
            if reserve:                        # room to stand in front of it
                fx, fy = FRONT[round(parts[0][3] / 90) * 90 % 360]
                r = parts[0][4]
                room.keep([r[0] + min(fx, 0) * 0.8, r[1] + min(fy, 0) * 0.8, r[2] + max(fx, 0) * 0.8, r[3] + max(fy, 0) * 0.8], 0)

        for place, model, count in sorted(wanted, key=lambda w: w[0] not in (MIDDLE, PEWS)):
            e = _extent(model)
            wide, deep = e[2] - e[0], e[3] - e[1]
            sides, spots = _walls(area), []
            if place == MIDDLE:
                for x0, y0, x1, y1 in layout.rects(area["polygon"]):
                    for i in range(int((x1 - x0) / 0.5) + 1):
                        for j in range(int((y1 - y0) / 0.5) + 1):
                            for yaw in (90, 0):
                                spots.append((x0 + i * 0.5, y0 + j * 0.5, yaw))
                rng.shuffle(spots)
                margin = 1.3
                inner = [[b[0] + margin, b[1] + margin, b[2] - margin, b[3] - margin] for b in room.boxes]
                tries = [p for p in (_lay(model, *s) for s in spots)
                         if any(all(b[0] <= q[4][0] and b[1] <= q[4][1] and q[4][2] <= b[2] and q[4][3] <= b[3] for q in p) for b in inner)]
            elif place == ROWS:
                longest = sorted(sides, key=lambda s: s[2] - s[3])[:2]
                n = max(1, count // 2)
                tries = [_lay(model, *_at_wall(s, s[2] + (s[3] - s[2]) * (k + 0.5 + shift) / n, deep), s[0])
                         for k in range(n) for shift in (0, 0.2, -0.2, 0.35, -0.35) for s in longest]
            elif place == PEWS:                # rows on both sides of an aisle, facing north to the altar
                x0, y0, x1, y1 = layout.rects(area["polygon"])[0]
                tries = [_lay(model, (x0 + x1) / 2 + side * (1.2 + wide / 2 + k * (wide + 0.1)), y1 - 6 - row * 1.7, 90)
                         for row in range(int((y1 - y0 - 10) / 1.7)) for k in (0, 1) for side in (-1, 1)]
            elif place == CORNER:
                tries = [_lay(model, *_at_wall(s, at, deep), s[0]) for s in sides
                         for at in (s[2] + wide / 2 + 0.1, s[3] - wide / 2 - 0.1)]
                rng.shuffle(tries)
            else:
                tries = [_lay(model, *_at_wall(s, s[2] + wide / 2 + 0.1 + k * 0.4, deep), s[0])
                         for s in sides for k in range(int((s[3] - s[2] - wide - 0.2) / 0.4) + 1)]
                rng.shuffle(tries)
            done = 0
            for parts in tries:
                if done >= count:
                    break
                if room.free(parts, 1.2 if place == MIDDLE else 0):
                    put(parts, place in (WALL, ROWS), 0.1 if place == PEWS else 1.2)
                    done += 1
    return out
