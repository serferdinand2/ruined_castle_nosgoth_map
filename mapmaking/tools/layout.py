#!/usr/bin/env python3
"""Load and check a castle layout.

    python3 tools/layout.py [layout/castle.json]
    python3 tools/layout.py --loaded [layout/castle.json]

The first form prints "ok", or one problem per line and exits 1. The second
prints the loaded form as JSON: every area has a polygon (halls and alleys get
theirs from their centre line) and every default is filled in. The format is
the one in the Task 4 contract.

Units are metres: x east, y north, z up, origin at the centre of the courtyard.
Every problem starts with the id of the area or link it is about.
"""
import copy
import heapq
import json
import math
import re
import sys
from collections import deque
from pathlib import Path

DEFAULT = Path(__file__).resolve().parent.parent / "layout" / "castle.json"

KINDS = ("safe", "open", "hall", "alley", "crypt", "outside")
ROOFED = ("safe", "hall", "crypt")
LINK_TYPES = ("stairs", "door", "path")
UNDER = ("solid", "open")
TEAMS = ("human", "vampire")
PICKUPS = ("station",)
LEVELS = (-8, 0, 6, 12, 18, 24, 30)  # floors of the rooms, crypts and open areas
ID = re.compile(r"[a-z0-9_]+")

WALL = 1.0             # stone between two areas, and around every room
RIM = 0.5              # low wall around a shaft
SLAB = 0.5             # thickness of a roof, and of a floor with open space below
STEEPEST = 35.0        # degrees, any stretch of a staircase
NARROWEST = 2.0        # link width
HEADROOM = 3.0         # clear height wherever someone walks
LANDING = 1.2          # free floor past the end of a link
ROOM_SIDE = 8.0        # smallest side of a room: small closed rooms are death traps
HALL_WIDTH = (2.5, 4.0)
LONGEST_RUN = 16.0     # straight stretch of a hall
BEND = 30.0            # degrees: a smaller turn doesn't break the line of sight
SHARPEST_TURN = 135.0  # degrees, for any centre line; sharper corners make silly mitres
LINK_HEIGHT = 3.5
TEAM_SIZE = 4
SPOTS = 3              # start spots per team, or more
ENEMY_GAP = 100.0      # between the start points of two teams
TEAM_GAP = 30.0        # between two start spots of one team
LAIR_GAP = 60.0        # on foot, from where humans start to any way into the catacombs
STATIONS = 8           # stations, each with ammo and health
AWAY = 30.0            # on foot, from any start spot to a station: who starts beside one never has to leave
TRIP = 90.0            # on foot, from where humans start to at least CHOICE stations
CHOICE = 2
FAIR = 2.0             # a station is for both teams if neither's way to it is more than this many times the other's
CONTESTED = 4          # so many of those stand above ground
NEXT = 70.0            # on foot, from a station to the next one: a used one needs two minutes to fill up again
SHELTER = 1.8          # whoever uses one has stone this near on both sides
EXPOSED = 2.0          # and no door or window closer than this to the station
GRAPPLES = 6           # points the Scout's grappling hook can hold on to
GRAPPLE_TOP = 18.0     # the highest floor one of them may lead to: the tower stays the vampires'
LEDGE = 7.0            # from any wall or yard to the edge of the cliff: the way round the castle
DROP = 40.0            # height of the cliff
ON = 0.01              # a point this close to a line is on it
STANDING = 0.05        # a start point or pickup this close to a floor stands on it
ARCH_ROOM = 3.0        # from the wall top under an arcade to the top of its arches
TINY = 0.01            # square metres


# --- loading ---

def load(path):
    """Read a layout file and return its loaded form."""
    with open(path, encoding="utf-8") as f:
        return complete(json.load(f))


def complete(data):
    """A copy of raw layout data with hall polygons and defaults filled in."""
    data = copy.deepcopy(data)
    if not isinstance(data, dict):
        return data
    for area in data.get("areas") or []:
        if not isinstance(area, dict):
            continue
        area.setdefault("under", "solid")
        area.setdefault("roof_rise", 0)
        area.setdefault("arcade", 0)
        if area.get("kind") in ("hall", "alley") and "path" in area and "width" in area:
            try:
                area["polygon"] = outline(area["path"], area["width"])
            except (TypeError, ValueError, IndexError, ZeroDivisionError):
                pass  # check() reports the bad path
    for link in data.get("links") or []:
        if isinstance(link, dict):
            link.setdefault("covered", link.get("type") == "door")
            link.setdefault("height", LINK_HEIGHT)
            link.setdefault("under", "solid")
            link.setdefault("breakable", False)
    for key in ("towers", "windows", "solids", "shafts", "furniture", "grapples"):
        data.setdefault(key, [])
    return data


def outline(path, width):
    """The outline of a centre line: mitre corners, flat ends, counter-clockwise."""
    right, left = _side(path, width / 2), _side(path, -width / 2)
    return [[_tidy(x), _tidy(y)] for x, y in right + left[::-1]]


def _tidy(v):
    v = round(v, 6) + 0.0  # + 0.0 turns -0.0 into 0.0
    return int(v) if v == int(v) else v


def _directions(path):
    out = []
    for p, q in zip(path, path[1:]):
        length = math.hypot(q[0] - p[0], q[1] - p[1])
        if length < 1e-9:
            raise ValueError("two points of the path are in the same place")
        out.append(((q[0] - p[0]) / length, (q[1] - p[1]) / length))
    return out


def _side(path, half):
    """The line `half` metres to the right of the path (left if negative)."""
    dirs = _directions(path)
    if not dirs:
        raise ValueError("a path needs two points")
    out = []
    for i, p in enumerate(path):
        before, after = dirs[max(i - 1, 0)], dirs[min(i, len(dirs) - 1)]
        n1, n2 = (before[1], -before[0]), (after[1], -after[0])
        s = 1 + n1[0] * n2[0] + n1[1] * n2[1]
        if s < 1e-6:
            raise ValueError("the path turns straight back")
        out.append((p[0] + half * (n1[0] + n2[0]) / s, p[1] + half * (n1[1] + n2[1]) / s))
    return out


def _pieces(path, width):
    """The strip of floor along a path, as one four-cornered piece per segment."""
    right, left = _side(path, width / 2), _side(path, -width / 2)
    return [[right[i], right[i + 1], left[i + 1], left[i]] for i in range(len(path) - 1)]


def _turns(path):
    """Degrees turned at each inner point of a path."""
    dirs = _directions(path)
    return [math.degrees(math.acos(max(-1, min(1, a[0] * b[0] + a[1] * b[1]))))
            for a, b in zip(dirs, dirs[1:])]


# --- plane geometry ---

def _cross(o, a, b):
    return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])


def signed_area(poly):
    """Area of a polygon seen from above; positive when counter-clockwise."""
    return sum(p[0] * q[1] - q[0] * p[1] for p, q in _edges(poly)) / 2


def _edges(poly):
    return list(zip(poly, poly[1:] + poly[:1]))


def _point_to_segment(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    length2 = dx * dx + dy * dy
    t = 0 if length2 == 0 else max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length2))
    return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)


def _segment_to_segment(a, b, c, d):
    d1, d2 = _cross(c, d, a), _cross(c, d, b)
    d3, d4 = _cross(a, b, c), _cross(a, b, d)
    if d1 * d2 < 0 and d3 * d4 < 0:
        return 0.0
    return min(_point_to_segment(a, c, d), _point_to_segment(b, c, d),
               _point_to_segment(c, a, b), _point_to_segment(d, a, b))


def _simple(poly):
    """True if no two edges of the polygon meet except neighbours at their corner."""
    n = len(poly)
    edges = _edges(poly)
    for i, (a, b) in enumerate(edges):
        if math.dist(a, b) < 1e-9:
            return False
        for j in range(i + 1, n):
            c, d = edges[j]
            if j == i + 1 or (i == 0 and j == n - 1):
                corner, p, q = (b, a, d) if j == i + 1 else (a, b, c)
                folds = ((p[0] - corner[0]) * (q[0] - corner[0])
                         + (p[1] - corner[1]) * (q[1] - corner[1])) > 0
                if abs(_cross(corner, p, q)) < 1e-9 and folds:
                    return False
            elif _segment_to_segment(a, b, c, d) < 1e-9:
                return False
    return True


def _convex(poly):
    n = len(poly)
    return signed_area(poly) > TINY and all(
        _cross(poly[i - 1], poly[i], poly[(i + 1) % n]) >= -1e-9 for i in range(n))


def inside(poly, p):
    """True if point p (only x and y are used) is inside the polygon."""
    x, y = p[0], p[1]
    result = False
    for (x0, y0), (x1, y1) in _edges(poly):
        if (y0 > y) != (y1 > y) and x < x0 + (y - y0) * (x1 - x0) / (y1 - y0):
            result = not result
    return result


# --- checking ---

def check(data):
    """Problems with loaded layout data, as sentences. An empty list means valid."""
    problems = _check_fields(data)
    if problems:
        return problems
    problems = _check_shapes(data)
    if problems:
        return problems
    areas = {a["id"]: a for a in data["areas"]}
    for rules in (_check_plateau, _check_areas, _check_halls, _check_reach, _check_links, _check_spacing,
                  _check_crossings, _check_spawns, _check_invasion, _check_stations, _check_reasons, _check_gothic, _check_furniture, _check_grapples):
        problems += rules(data, areas)
    return problems


def _number(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def _points(v, size, fewest):
    return (isinstance(v, list) and len(v) >= fewest
            and all(isinstance(p, list) and len(p) == size and all(map(_number, p)) for p in v))


def _point(v, size):
    return isinstance(v, list) and len(v) == size and all(map(_number, v))


def _rect(v):
    return _point(v, 4) and v[0] < v[2] and v[1] < v[3]


def _say(v):
    return json.dumps(v) if len(json.dumps(v)) < 40 else type(v).__name__


def _need(out, who, item, rules):
    for field, ok, what in rules:
        if field not in item:
            out.append(f"{who}: '{field}' is missing")
        elif not ok(item[field]):
            out.append(f"{who}: '{field}' must be {what}, not {_say(item[field])}")


def _check_fields(data):
    if not isinstance(data, dict):
        return ["layout: must be an object with areas, links, spawns and pickups"]
    out = [f"layout: '{key}' must be a list"
           for key in ("areas", "links", "spawns", "pickups", "towers", "windows", "solids", "shafts",
                       "furniture", "grapples")
           if not isinstance(data.get(key), list)]
    if out:
        return out
    out += _check_plateau_fields(data.get("plateau"))
    area_ids, link_ids = [], []
    for i, area in enumerate(data["areas"], 1):
        if not isinstance(area, dict):
            out.append(f"area {i}: must be an object")
            continue
        who = area["id"] if isinstance(area.get("id"), str) and area["id"] else f"area {i}"
        area_ids.append(who)
        rules = [("id", lambda v: isinstance(v, str) and ID.fullmatch(v),
                  "lowercase letters, digits and _"),
                 ("name", lambda v: isinstance(v, str) and v.strip(), "some text"),
                 ("kind", lambda v: v in KINDS, " or ".join(KINDS)),
                 ("floor", _number, "a number"),
                 ("height", lambda v: _number(v) and v >= 0, "a number, 0 or more"),
                 ("polygon", lambda v: _points(v, 2, 3), "a list of 3 or more [x, y]"),
                 ("roof", lambda v: isinstance(v, bool), "true or false"),
                 ("climbable", lambda v: isinstance(v, bool), "true or false"),
                 ("under", lambda v: v in UNDER, "solid or open"),
                 ("roof_rise", lambda v: _number(v) and v >= 0, "a number, 0 or more"),
                 ("arcade", lambda v: _number(v) and v >= 0, "a number, 0 or more")]
        if area.get("kind") in ("hall", "alley"):
            rules += [("path", lambda v: _points(v, 2, 2), "a list of 2 or more [x, y]"),
                      ("width", lambda v: _number(v) and v > 0, "a number above 0")]
        _need(out, who, area, rules)
    for i, link in enumerate(data["links"], 1):
        if not isinstance(link, dict):
            out.append(f"link {i}: must be an object")
            continue
        who = link["id"] if isinstance(link.get("id"), str) and link["id"] else f"link {i}"
        link_ids.append(who)
        _need(out, who, link, [
            ("id", lambda v: isinstance(v, str) and ID.fullmatch(v),
             "lowercase letters, digits and _"),
            ("from", lambda v: v in area_ids, "the id of an area"),
            ("to", lambda v: v in area_ids, "the id of an area"),
            ("type", lambda v: v in LINK_TYPES, " or ".join(LINK_TYPES)),
            ("width", lambda v: _number(v) and v > 0, "a number above 0"),
            ("points", lambda v: _points(v, 3, 2), "a list of 2 or more [x, y, z]"),
            ("covered", lambda v: isinstance(v, bool), "true or false"),
            ("height", lambda v: _number(v) and v > 0, "a number above 0"),
            ("under", lambda v: v in UNDER, "solid or open"),
            ("breakable", lambda v: isinstance(v, bool), "true or false")])
        if link.get("breakable") is True and link.get("type") != "door":
            out.append(f"{who}: only a door can be a wall that breaks")
    size = ("a number above 0", lambda v: _number(v) and v > 0)
    extra_ids = []
    for key, rules in (
            ("windows", [("area", lambda v: v in area_ids, "the id of an area"),
                         ("pos", lambda v: _point(v, 2), "[x, y]"), ("width", size[1], size[0]),
                         ("sill", lambda v: _number(v) and v >= 0, "a number, 0 or more"),
                         ("height", size[1], size[0])]),
            ("solids", [("name", lambda v: isinstance(v, str) and v.strip(), "some text"),
                        ("kind", lambda v: isinstance(v, str) and ID.fullmatch(v), "a word"),
                        ("rect", _rect, "[x0, y0, x1, y1]"), ("floor", _number, "a number"),
                        ("height", size[1], size[0])]),
            ("shafts", [("name", lambda v: isinstance(v, str) and v.strip(), "some text"),
                        ("rect", _rect, "[x0, y0, x1, y1]"), ("from", _number, "a number"),
                        ("to", _number, "a number")]),
            ("furniture", [("model", lambda v: isinstance(v, str) and v.isalnum(), "the name of a model"),
                           ("area", lambda v: v in area_ids, "the id of an area"),
                           ("pos", lambda v: _point(v, 3), "[x, y, z]"), ("yaw", _number, "a number"),
                           ("rect", _rect, "[x0, y0, x1, y1]"), ("height", size[1], size[0])]),
            ("grapples", [("area", lambda v: v in area_ids, "the id of an area"),
                          ("hook", lambda v: _point(v, 3), "[x, y, z]"),
                          ("land", lambda v: _point(v, 3), "[x, y, z]")])):
        for i, thing in enumerate(data[key], 1):
            if not isinstance(thing, dict):
                out.append(f"{key[:-1]} {i}: must be an object")
                continue
            who = thing["id"] if isinstance(thing.get("id"), str) and thing["id"] else f"{key[:-1]} {i}"
            extra_ids.append(who)
            _need(out, who, thing, [("id", lambda v: isinstance(v, str) and ID.fullmatch(v),
                                     "lowercase letters, digits and _")] + rules)
    tower_ids = []
    for i, tower in enumerate(data["towers"], 1):
        if not isinstance(tower, dict):
            out.append(f"tower {i}: must be an object")
            continue
        who = tower["id"] if isinstance(tower.get("id"), str) and tower["id"] else f"tower {i}"
        tower_ids.append(who)
        _need(out, who, tower, [
            ("id", lambda v: isinstance(v, str) and ID.fullmatch(v),
             "lowercase letters, digits and _"),
            ("name", lambda v: isinstance(v, str) and v.strip(), "some text"),
            ("center", lambda v: _point(v, 2), "[x, y]"),
            ("radius", lambda v: _number(v) and v > 0, "a number above 0"),
            ("top", lambda v: _number(v) and v > 0, "a number above 0"),
            ("spire", lambda v: _number(v) and v >= 0, "a number, 0 or more")])
    for kind, ids in (("areas", area_ids), ("links", link_ids), ("towers", tower_ids),
                      ("things", extra_ids)):
        for twice in sorted({i for i in ids if ids.count(i) > 1}):
            out.append(f"{twice}: two {kind} have this id")
    for i, spawn in enumerate(data["spawns"], 1):
        if not isinstance(spawn, dict):
            out.append(f"spawn {i}: must be an object")
            continue
        who = f"spawn {i} ({spawn['team']})" if spawn.get("team") in TEAMS else f"spawn {i}"
        _need(out, who, spawn, [("team", lambda v: v in TEAMS, "human or vampire"),
                                ("spot", lambda v: isinstance(v, str) and v.strip(), "some text"),
                                ("pos", lambda v: _point(v, 3), "[x, y, z]"),
                                ("yaw", _number, "a number")])
    for i, pickup in enumerate(data["pickups"], 1):
        if not isinstance(pickup, dict):
            out.append(f"pickup {i}: must be an object")
            continue
        who = f"pickup {i} ({pickup['type']})" if pickup.get("type") in PICKUPS else f"pickup {i}"
        _need(out, who, pickup, [("type", lambda v: v in PICKUPS, "station"),
                                 ("area", lambda v: v in area_ids, "the id of an area"),
                                 ("pos", lambda v: _point(v, 3), "[x, y, z]"),
                                 ("yaw", lambda v: v in (0, 90, 180, 270), "0, 90, 180 or 270"),
                                 ("rect", _rect, "[x0, y0, x1, y1]"),
                                 ("height", lambda v: _number(v) and v > 0, "a number above 0")])
    return out


def _check_shapes(data):
    out = []
    for area in data["areas"]:
        who, poly = area["id"], area["polygon"]
        if area["kind"] in ("hall", "alley"):
            problem = _path_shape(who, "path", area["path"], area["width"])
            if problem:
                out += problem
                continue
        if not all(_straight(a, b) for a, b in _edges(poly)):
            out.append(f"{who}: every side must run along x or y (square corners)")
        elif not _simple(poly):
            out.append(f"{who}: its polygon crosses or touches itself")
        elif signed_area(poly) <= 0:
            out.append(f"{who}: its polygon runs clockwise; it must run counter-clockwise "
                       f"seen from above")
    for link in data["links"]:
        who, pts = link["id"], link["points"]
        for i, (p, q) in enumerate(zip(pts, pts[1:]), 1):
            if math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-9:
                out.append(f"{who}: segment {i} goes straight up or repeats a point")
                break
            if not _straight(p, q):
                out.append(f"{who}: segment {i} must run along x or y")
                break
        else:
            problem = _path_shape(who, "centre line", [p[:2] for p in pts], link["width"])
            out += problem
            if problem:
                continue
            turns = [0] + _turns([p[:2] for p in pts]) + [0]
            for i, (p, q) in enumerate(zip(pts, pts[1:])):
                if abs(p[2] - q[2]) > 1e-9 and max(turns[i], turns[i + 1]) > 1:
                    out.append(f"{who}: segment {i + 1} slopes into a corner; put a level "
                               f"landing before it")
    return out


def _straight(a, b):
    return abs(a[0] - b[0]) < 1e-6 or abs(a[1] - b[1]) < 1e-6


def _path_shape(who, what, path, width):
    try:
        turns = _turns(path)
        pieces = _pieces(path, width)
    except ValueError as e:
        return [f"{who}: its {what} is unusable: {e}"]
    for i, turn in enumerate(turns, 2):
        if turn > SHARPEST_TURN:
            return [f"{who}: its {what} turns {turn:.0f} degrees at point {i}; "
                    f"at most {SHARPEST_TURN:.0f}"]
    for i, piece in enumerate(pieces, 1):
        if not _convex(piece):
            return [f"{who}: segment {i} of its {what} is too short for its width and corners"]
    return []


def _links_of(data, area_id):
    return [link for link in data["links"] if area_id in (link["from"], link["to"])]


def _ways_of(data, area_id):
    """the links of an area that are open from the start: a wall that breaks is shut until a Tyrant runs into it"""
    return [link for link in _links_of(data, area_id) if not link.get("breakable")]


def _m(v):
    return f"{round(v, 2):g}"


# --- boxes: [x0, y0, x1, y1] seen from above, with a lowest and a highest z ---

def rects(poly):
    """A polygon with square corners, cut into rectangles."""
    xs, ys = sorted({p[0] for p in poly}), sorted({p[1] for p in poly})
    out = []
    for y0, y1 in zip(ys, ys[1:]):
        run = None
        for x0, x1 in zip(xs, xs[1:]):
            if inside(poly, ((x0 + x1) / 2, (y0 + y1) / 2)):
                if run:
                    run[2] = x1
                else:
                    run = [x0, y0, x1, y1]
                    out.append(run)
            else:
                run = None
    return out


def _apart(a, b):
    """How far two rectangles are apart along x or y; negative when they overlap."""
    return max(max(a[0], b[0]) - min(a[2], b[2]), max(a[1], b[1]) - min(a[3], b[3]))


def _hull(boxes):
    """The rectangle around a list of rectangles."""
    return [min(b[0] for b in boxes), min(b[1] for b in boxes),
            max(b[2] for b in boxes), max(b[3] for b in boxes)]


def _ceiling(area):
    """The top of the free space of an area: its ceiling, or headroom over an open floor."""
    return area["floor"] + (area["height"] if area["roof"] else max(HEADROOM, area["height"]))


def _stone_top(area, over):
    """The top of the stone over an area; `over` is True for something right above it."""
    if not area["roof"]:
        return _ceiling(area)
    return _ceiling(area) + SLAB + (area["roof_rise"] if over else 0)


def link_boxes(link):
    """The free space a link needs, as dicts: r (rectangle), lo (floor), hi (headroom)."""
    pts, out = link["points"], []
    top = max(pts[0][2], pts[-1][2])
    open_from = top - (2 * SLAB + 0.01 if top > 0 else SLAB)  # a well this close to the floor is opened
    for piece, p, q in zip(_pieces([p[:2] for p in pts], link["width"]), pts, pts[1:]):
        rise = q[2] - p[2]
        n = 1 if abs(rise) < 1e-9 else max(1, math.ceil(abs(rise) / 0.75))
        x0, x1 = min(v[0] for v in piece), max(v[0] for v in piece)
        y0, y1 = min(v[1] for v in piece), max(v[1] for v in piece)
        along = 0 if abs(q[0] - p[0]) > abs(q[1] - p[1]) else 1
        up = q[along] > p[along]
        for i in range(n):
            s0, s1 = (i / n, (i + 1) / n) if up else (1 - (i + 1) / n, 1 - i / n)
            r = ([x0 + (x1 - x0) * s0, y0, x0 + (x1 - x0) * s1, y1] if along == 0
                 else [x0, y0 + (y1 - y0) * s0, x1, y0 + (y1 - y0) * s1])
            z0, z1 = p[2] + rise * i / n, p[2] + rise * (i + 1) / n
            hi = max(z0, z1) + link["height"]
            if link["type"] == "stairs" and not link["covered"] and hi > open_from:
                hi = max(hi, top)
            out.append({"r": r, "lo": min(z0, z1), "hi": hi})
    return out


def _on_edge(area, p):
    return any(_point_to_segment(p, a, b) <= ON for a, b in _edges(area["polygon"]))


def landings(link):
    """The floor just past each end of a link, which has to stay free."""
    pts, half, out = link["points"], link["width"] / 2, []
    for p, q, aid in ((pts[0], pts[1], link["from"]), (pts[-1], pts[-2], link["to"])):
        d = _directions([q[:2], p[:2]])[0]
        e = (p[0] + d[0] * LANDING, p[1] + d[1] * LANDING)
        side = (abs(d[1]) * half, abs(d[0]) * half)
        out.append({"r": [min(p[0], e[0]) - side[0], min(p[1], e[1]) - side[1],
                          max(p[0], e[0]) + side[0], max(p[1], e[1]) + side[1]],
                    "lo": p[2], "hi": p[2] + HEADROOM, "area": aid})
    return out


def _check_areas(data, areas):
    out = []
    for area in data["areas"]:
        who, kind = area["id"], area["kind"]
        if kind in ROOFED and not area["roof"]:
            out.append(f"{who}: a {kind} area needs a roof")
        if kind == "open":
            if area["roof"]:
                out.append(f"{who}: an open area must not have a roof")
            if not area["climbable"]:
                out.append(f"{who}: an open area must be climbable")
        ways, need = len(_ways_of(data, who)), 2 if area["roof"] else 1
        if ways < need:
            out.append(f"{who}: needs at least {need} links (ways in and out); it has {ways}")
        if kind in ("safe", "crypt", "open") and area["floor"] not in LEVELS:
            out.append(f"{who}: floor {_m(area['floor'])} is not a level; floors "
                       f"are {', '.join(map(str, LEVELS))}")
        if kind == "crypt" and _ceiling(area) > -SLAB:
            out.append(f"{who}: a crypt must lie under the ground")
        if kind == "outside" and (area["floor"] != 0 or area["height"] != 0):
            out.append(f"{who}: an outside area is open ground: floor 0 and height 0")
        if area["roof"] and area["height"] < HEADROOM - 1e-9:
            out.append(f"{who}: only {_m(area['height'])} m of headroom under its roof; "
                       f"at least {_m(HEADROOM)}")
        if kind in ("safe", "crypt") and "within" not in area:
            xs, ys = [p[0] for p in area["polygon"]], [p[1] for p in area["polygon"]]
            side = min(max(xs) - min(xs), max(ys) - min(ys))
            if side < ROOM_SIDE:
                out.append(f"{who}: only {_m(side)} m across; a room is at least "
                           f"{_m(ROOM_SIDE)} m, or it is a death trap")
        if "within" in area:
            parent = areas.get(area["within"])
            if parent is None or parent is area or not parent["roof"]:
                out.append(f"{who}: 'within' must name another area with a roof")
            elif not all(any(_apart(r, big) <= -min(r[2] - r[0], r[3] - r[1]) + 1e-6
                             for big in rects(parent["polygon"])) for r in rects(area["polygon"])):
                out.append(f"{who}: sticks out of {parent['id']}")
            elif (area["floor"] - SLAB < parent["floor"] + HEADROOM
                  or _ceiling(area) > _ceiling(parent) + 1e-9):
                out.append(f"{who}: doesn't fit under the ceiling of {parent['id']}")
    return out


def _check_halls(data, areas):
    out = []
    for area in data["areas"]:
        who = area["id"]
        if area["kind"] != "hall":
            continue
        low, high = HALL_WIDTH
        if not low - 1e-9 <= area["width"] <= high + 1e-9:
            out.append(f"{who}: {_m(area['width'])} m wide; a hall is {_m(low)} to {_m(high)} m wide")
        path = area["path"]
        lengths = [math.dist(p, q) for p, q in zip(path, path[1:])]
        runs = [lengths[0]]
        for turn, length in zip(_turns(path), lengths[1:]):
            if turn >= BEND:
                runs.append(length)
            else:
                runs[-1] += length
        if len(runs) == 1:
            out.append(f"{who}: has no bend; a hall turns at least once")
        if max(runs) > LONGEST_RUN + 1e-9:
            out.append(f"{who}: has a straight run of {_m(max(runs))} m; at most {_m(LONGEST_RUN)}")
    return out


def _check_reach(data, areas):
    if "courtyard" not in areas:
        return ["courtyard: missing; every area must be reachable from it"]
    seen, todo = {"courtyard"}, deque(["courtyard"])
    while todo:
        here = todo.popleft()
        for link in _ways_of(data, here):
            there = link["to"] if link["from"] == here else link["from"]
            if there not in seen:
                seen.add(there)
                todo.append(there)
    return [f"{a['id']}: can't be reached on foot from the courtyard"
            for a in data["areas"] if a["id"] not in seen]


def _holes(data):
    """The shafts as ways down: (id, area above or None, its point, room below or None, its point)."""
    for shaft in data["shafts"]:
        x, y = (shaft["rect"][0] + shaft["rect"][2]) / 2, (shaft["rect"][1] + shaft["rect"][3]) / 2
        here = [a for a in data["areas"] if inside(a["polygon"], (x, y))]
        above = next((a for a in here if abs(a["floor"] - shaft["to"]) <= STANDING), None)
        below = max((a for a in here if a["floor"] < shaft["from"]), key=lambda a: a["floor"], default=None)
        yield shaft["id"], above, (x, y, shaft["to"]), below, (x, y, below["floor"] if below else shaft["from"])


def on_foot(data, area_id, pos):
    """Distances on foot from a point in an area: call the result with another area and a point in it.

    Rooms are crossed in straight lines from door to door, so a distance is a little too
    short rather than too long. Holes in the floor count as ways too, walls that break don't.
    """
    ways = [(i["from"], i["points"][0], i["to"], i["points"][-1], sum(math.dist(p, q) for p, q in zip(i["points"], i["points"][1:])))
            for i in data["links"] if not i.get("breakable")]
    ways += [(a["id"], p, b["id"], q, math.dist(p, q)) for _, a, p, b, q in _holes(data) if a and b]
    doors = {}
    for a, p, b, q, length in ways:
        doors.setdefault(a, []).append((p, b, q, length))
        doors.setdefault(b, []).append((q, a, p, length))
    reached, todo = {}, [(0.0, area_id, tuple(pos))]
    while todo:
        so_far, here, at = heapq.heappop(todo)
        if at in reached.setdefault(here, {}):
            continue
        reached[here][at] = so_far
        for p, there, q, length in doors.get(here, []):
            heapq.heappush(todo, (so_far + math.dist(at, p) + length, there, tuple(q)))
    return lambda area, point: min((d + math.dist(p, point) for p, d in reached.get(area, {}).items()), default=math.inf)


def _from_starts(data):
    """{team: {start spot: distances on foot from its middle}}"""
    walks, spots = {"human": {}, "vampire": {}}, {}
    for spawn in data["spawns"]:
        spots.setdefault((spawn["team"], spawn["spot"]), []).append(spawn["pos"])
    for (team, spot), pts in spots.items():
        where = next((a["id"] for a in data["areas"] if _standing_in(a, pts[0])), None)
        if where:   # _check_spawns reports the others
            walks[team][spot] = on_foot(data, where, [sum(p[i] for p in pts) / len(pts) for i in range(3)])
    return walks


def _check_invasion(data, areas):
    """The catacombs belong to the vampires at first: humans start far from the ways in, and get to each crypt later."""
    walks = _from_starts(data)
    ways = [(hole, above["id"], p) for hole, above, p, _, q in _holes(data)           # a hole between two upper floors is none
            if above and above["floor"] >= 0 and q[2] < 0]
    for link in data["links"]:
        a, b = (link["from"], link["points"][0]), (link["to"], link["points"][-1])
        if (areas[a[0]]["floor"] < 0) != (areas[b[0]]["floor"] < 0):
            ways.append((link["id"], *(b if areas[a[0]]["floor"] < 0 else a)))
    out = []
    for spot, walk in walks["human"].items():
        for way, area, p in ways:
            if walk(area, p) < LAIR_GAP:
                out.append(f"human start spot {spot}: {way}, a way into the catacombs, is only {_m(walk(area, p))} m away on foot; "
                           f"at least {_m(LAIR_GAP)}")
    for crypt in data["areas"]:
        if crypt["kind"] != "crypt":
            continue
        middle = [sum(p[i] for p in crypt["polygon"]) / len(crypt["polygon"]) for i in (0, 1)] + [crypt["floor"]]
        humans, vampires = (min((w(crypt["id"], middle) for w in walks[t].values()), default=math.inf) for t in TEAMS)
        if humans < vampires:
            out.append(f"{crypt['id']}: humans get there ({_m(humans)} m on foot) before the vampires ({_m(vampires)} m)")
    return out


def _check_plateau_fields(plateau):
    if not isinstance(plateau, dict):
        return ["plateau: missing; the castle stands on a cliff, so it needs an outline and a drop"]
    if not _points(plateau.get("outline"), 2, 3):
        return ["plateau: its outline must be a list of at least 3 points [x, y]"]
    if not _number(plateau.get("drop")) or plateau["drop"] < DROP:
        return [f"plateau: its drop must be a number, at least {_m(DROP)} m"]
    if not _simple(plateau["outline"]):
        return ["plateau: its outline crosses itself"]
    return [] if signed_area(plateau["outline"]) > 0 else ["plateau: its outline must go round counter-clockwise"]


def _check_plateau(data, areas):
    """Everything stands on the plateau, and there is a way round the castle along the cliff."""
    rim, out = data["plateau"]["outline"], []
    for area in data["areas"]:
        if not all(inside(rim, p) for p in area["polygon"]):
            out.append(f"{area['id']}: reaches over the edge of the cliff")
        elif area["kind"] != "outside":
            gap = min(_segment_to_segment(a, b, c, d) for a, b in _edges(area["polygon"]) for c, d in _edges(rim))
            if gap < LEDGE:
                out.append(f"{area['id']}: only {_m(gap)} m from the cliff; at least {_m(LEDGE)}, so there is a way round the castle")
    return out


def _check_links(data, areas):
    out = []
    openings = []  # (area id, edge, distance along the edge, half width, link id)
    for link in data["links"]:
        who, pts = link["id"], link["points"]
        if link["from"] == link["to"]:
            out.append(f"{who}: joins {link['from']} to itself")
        for p, q, aid, which in ((pts[0], pts[1], link["from"], "first"),
                                 (pts[-1], pts[-2], link["to"], "last")):
            _check_end(out, link, p, q, areas[aid], which)
            for i, (a, b) in enumerate(_edges(areas[aid]["polygon"])):
                if _point_to_segment(p, a, b) <= ON:
                    openings.append((aid, i, math.dist(a, p[:2]), link["width"] / 2, who))
        if link["width"] < NARROWEST - 1e-9:
            out.append(f"{who}: {_m(link['width'])} m wide; a link is at least "
                       f"{_m(NARROWEST)} m wide")
        if link["height"] < HEADROOM - 1e-9:
            out.append(f"{who}: only {_m(link['height'])} m of headroom; at least "
                       f"{_m(HEADROOM)}")
        if link["type"] in ("door", "path"):
            ends_differ = areas[link["from"]]["floor"] != areas[link["to"]]["floor"]
            if ends_differ or any(abs(p[2] - pts[0][2]) > 1e-9 for p in pts):
                out.append(f"{who}: a {link['type']} must be level, between areas on the "
                           f"same floor; use stairs")
        else:
            for i, (p, q) in enumerate(zip(pts, pts[1:]), 1):
                run = math.hypot(q[0] - p[0], q[1] - p[1])
                slope = math.degrees(math.atan2(abs(q[2] - p[2]), run))
                if slope > STEEPEST + 1e-9:
                    out.append(f"{who}: segment {i} climbs at {slope:.1f} degrees; stairs are "
                               f"at most {STEEPEST:.0f} degrees")
    for i, (aid, edge, at, half, who) in enumerate(openings):
        for aid2, edge2, at2, half2, other in openings[:i]:
            if (aid, edge) == (aid2, edge2) and who != other and abs(at - at2) < half + half2:
                out.append(f"{who}: its opening into {aid} overlaps the opening of {other}")
    return out


def _check_end(out, link, p, q, area, which):
    who, aid, half = link["id"], area["id"], link["width"] / 2
    if abs(p[2] - area["floor"]) > ON:
        out.append(f"{who}: its {which} point is at z {_m(p[2])}, not on {aid}'s floor "
                   f"(z {_m(area['floor'])})")
    edges = [(a, b) for a, b in _edges(area["polygon"]) if _point_to_segment(p, a, b) <= ON]
    if edges:
        if not any(math.dist(p[:2], a) >= half - ON and math.dist(p[:2], b) >= half - ON
                   for a, b in edges):
            out.append(f"{who}: its opening into {aid} doesn't fit on the edge; its {which} point "
                       f"must be at least {_m(half)} m from both corners of that edge")
        return
    if link["type"] != "stairs" or not inside(area["polygon"], p):
        out.append(f"{who}: its {which} point ({_m(p[0])}, {_m(p[1])}) is not on an edge "
                   f"of {aid}" + (" or inside it" if link["type"] == "stairs" else ""))
        return
    land = next(x for x in landings(link) if x["area"] == aid)["r"]
    if not any(_apart(land, r) <= -min(land[2] - land[0], land[3] - land[1]) + 1e-6
               for r in rects(area["polygon"])):
        out.append(f"{who}: its {which} point leaves less than {_m(LANDING)} m of {aid} to step on")


def _family(area):
    return {area["id"], area.get("within")}


def _check_spacing(data, areas):
    out = []
    listed = data["areas"]
    boxes = {a["id"]: rects(a["polygon"]) for a in listed}
    for i, a in enumerate(listed):
        for b in listed[i + 1:]:
            if a.get("within") == b["id"] or b.get("within") == a["id"]:
                continue
            gap = min(_apart(p, q) for p in boxes[a["id"]] for q in boxes[b["id"]])
            if gap >= WALL - 1e-6 or ("outside" in (a["kind"], b["kind"]) and gap >= 0):
                continue
            lower, upper = sorted((a, b), key=lambda x: x["floor"])
            if lower["floor"] == upper["floor"]:
                out.append(f"{a['id']}: " + (f"overlaps {b['id']} on the same floor" if gap < 0 else
                           f"only {_m(gap)} m apart from {b['id']}; the wall between two areas "
                           f"is at least {_m(WALL)} m thick"))
            elif upper["floor"] - SLAB < _stone_top(lower, gap < 0) - 1e-9:
                out.append(f"{upper['id']}: its slab (underside at z {_m(upper['floor'] - SLAB)}) "
                           f"is too low over {lower['id']}; it must be at z "
                           f"{_m(_stone_top(lower, gap < 0))} or higher")
            elif not lower["roof"] and upper["under"] != "open":
                out.append(f"{upper['id']}: is above part of {lower['id']}, so it needs "
                           f"under: open")
    return out


def _check_crossings(data, areas):
    """Links keep clear of every other area, link, solid and landing."""
    out = []
    links = data["links"]
    boxes = {link["id"]: link_boxes(link) for link in links}
    lands = {link["id"]: landings(link) for link in links}
    rooms = {area["id"]: rects(area["polygon"]) for area in data["areas"]}
    around = {key: _hull([x["r"] for x in boxes[key] + lands[key]]) for key in boxes}
    hulls = {key: _hull(value) for key, value in rooms.items()}
    for link in links:
        who, family = link["id"], _family(areas[link["from"]]) | _family(areas[link["to"]])
        pts = link["points"]
        base = min(pts[0][2], pts[-1][2])
        for area in data["areas"]:
            if area["id"] in family or area.get("within") in family - {None}:
                continue
            need = WALL if link["covered"] or area["roof"] else 0
            if _apart(around[who], hulls[area["id"]]) >= WALL:
                continue
            for box in boxes[who]:
                gap = min(_apart(box["r"], r) for r in rooms[area["id"]])
                if gap >= need - 1e-6:
                    continue
                low = base if not link["covered"] and link["under"] == "solid" else box["lo"]
                above = low - SLAB >= _stone_top(area, gap < 0) - 1e-6
                below = area["floor"] - SLAB >= box["hi"] - 1e-6
                if above and link["covered"] and link["under"] == "solid" and not area["roof"]:
                    out.append(f"{who}: passes over {area['id']}, so it needs under: open")
                    break
                if not (above or below):
                    out.append(f"{who}: runs into {area['id']} at z {_m(box['lo'])} to "
                               f"{_m(box['hi'])} near ({_m(box['r'][0])}, {_m(box['r'][1])}); it "
                               f"must stay {_m(WALL)} m away or leave headroom")
                    break
    for i, a in enumerate(links):
        for b in links[i + 1:]:
            need = WALL if a["covered"] and b["covered"] else 0
            if _apart(around[a["id"]], around[b["id"]]) >= WALL:
                continue
            hit = next((p for p in boxes[a["id"]] for q in boxes[b["id"]]
                        if _apart(p["r"], q["r"]) < need - 1e-6
                        and not (p["lo"] - SLAB >= q["hi"] - 1e-6 or q["lo"] - SLAB >= p["hi"] - 1e-6)),
                       None)
            if hit:
                out.append(f"{a['id']}: runs into {b['id']} near ({_m(hit['r'][0])}, "
                           f"{_m(hit['r'][1])}), z {_m(hit['lo'])}")
            for p, q in ((a, b), (b, a)):
                for land in lands[p["id"]]:
                    if any(_apart(land["r"], x["r"]) < -1e-6 and x["lo"] < land["hi"] - 1e-6
                           and x["hi"] > land["lo"] + 1e-6 for x in boxes[q["id"]]):
                        out.append(f"{q['id']}: is in the way where {p['id']} meets {land['area']}")
                        break
        for solid in data["solids"]:
            if _apart(around[a["id"]], solid["rect"]) >= 0:
                continue
            z0, z1 = solid["floor"], solid["floor"] + solid["height"]
            for x in boxes[a["id"]] + lands[a["id"]]:
                if _apart(solid["rect"], x["r"]) < -1e-6 and z0 < x["hi"] - 1e-6 and z1 > x["lo"] + 1e-6:
                    out.append(f"{solid['id']}: stands in the way of {a['id']}")
                    break
    return out


def _is_rectangle(poly):
    return len(poly) == 4 and all(_straight(a, b) for a, b in _edges(poly))


def _check_gothic(data, areas):
    """Steep roofs, arcades, solid things, windows, shafts and round towers."""
    out = []
    for area in data["areas"]:
        who = area["id"]
        if area["roof_rise"] and not area["roof"]:
            out.append(f"{who}: has a roof_rise but no roof")
        elif area["roof_rise"] and not _is_rectangle(area["polygon"]):
            out.append(f"{who}: a steep roof (roof_rise) needs a rectangle to stand on")
        if area["arcade"] and area["roof"]:
            out.append(f"{who}: an arcade is only for an area without a roof")
        elif area["arcade"] and area["arcade"] < area["height"] + ARCH_ROOM:
            out.append(f"{who}: its arcade must reach {_m(area['height'] + ARCH_ROOM)} m or more "
                       f"above the floor, to leave room for the arches")
    for solid in data["solids"]:
        r = solid["rect"]
        # nothing is over a terrace but the sky, so the roof of a station stands higher there than the parapet
        home = [a for a in data["areas"] if a["floor"] <= solid["floor"] <= max(_ceiling(a), a["floor"] + 4 if solid["kind"] == "canopy" and not a["roof"] else 0)
                and any(_apart(r, q) <= -min(r[2] - r[0], r[3] - r[1]) + 1e-6 for q in rects(a["polygon"]))]
        if not home:
            out.append(f"{solid['id']}: doesn't stand inside an area")
        elif all(a["roof"] and solid["floor"] + solid["height"] > _ceiling(a) + 1e-6 for a in home):
            out.append(f"{solid['id']}: is taller than {home[0]['id']}")
    for window in data["windows"]:
        who, area, half = window["id"], areas[window["area"]], window["width"] / 2
        p = window["pos"]
        edge = next(((a, b) for a, b in _edges(area["polygon"]) if _point_to_segment(p, a, b) <= ON
                     and math.dist(p, a) >= half and math.dist(p, b) >= half), None)
        if edge is None:
            out.append(f"{who}: doesn't fit on an edge of {area['id']}")
            continue
        if not area["roof"] or window["sill"] + window["height"] > area["height"] + 1e-6:
            out.append(f"{who}: doesn't fit under the ceiling of {area['id']}")
        d = _directions([edge[0], edge[1]])[0]
        away = (p[0] + d[1] * (WALL + 0.3), p[1] - d[0] * (WALL + 0.3))
        z = area["floor"] + window["sill"]
        for other in data["areas"]:
            if other["roof"] and inside(other["polygon"], away) and other["floor"] - SLAB < z < _ceiling(other) + SLAB:
                out.append(f"{who}: looks into {other['id']}, not outside")
        for link in _links_of(data, area["id"]):
            for q in (link["points"][0], link["points"][-1]):
                if _point_to_segment(q, *edge) <= ON and math.dist(q[:2], p) < half + link["width"] / 2 + 0.3 \
                        and abs(q[2] - area["floor"]) < ON:
                    out.append(f"{who}: is too close to the opening of {link['id']}")
    for shaft in data["shafts"]:
        who, r = shaft["id"], shaft["rect"]
        def holds(a):
            return any(_apart(r, q) <= -min(r[2] - r[0], r[3] - r[1]) + 1e-6 for q in rects(a["polygon"]))
        if not any(holds(a) and abs(a["floor"] - shaft["to"]) < ON for a in data["areas"]):
            out.append(f"{who}: its upper end is not in the floor of an area")
        if not any(holds(a) and a["roof"] and a["floor"] < shaft["from"] <= _ceiling(a) + ON for a in data["areas"]):
            out.append(f"{who}: its lower end is not in the ceiling of a room")
        for link in data["links"]:
            if any(_apart(r, x["r"]) < RIM - 1e-6 and x["lo"] < shaft["to"] + RIM and x["hi"] > shaft["from"]
                   for x in link_boxes(link)):
                out.append(f"{who}: runs into {link['id']}")
    for tower in data["towers"]:
        who, center, radius = tower["id"], tower["center"], tower["radius"]
        for area in data["areas"]:
            away = min(_point_to_segment(center, a, b) for a, b in _edges(area["polygon"]))
            if inside(area["polygon"], center) or away < radius - 1e-6:
                out.append(f"{who}: reaches into {area['id']}; towers stand outside every area")
        for link in data["links"]:
            pts = link["points"]
            away = min(_point_to_segment(center, p[:2], q[:2]) for p, q in zip(pts, pts[1:]))
            if away < radius + link["width"] / 2 - 1e-6:
                out.append(f"{who}: stands on {link['id']}")
    return out


def _standing_in(area, pos):
    return abs(pos[2] - area["floor"]) <= STANDING and inside(area["polygon"], pos)


def _check_spawns(data, areas):
    out = []
    steps = [(link["id"], x) for link in data["links"] if link["type"] == "stairs" for x in link_boxes(link)]

    def blocked_by(pos):
        for solid in data["solids"] + [dict(f, floor=f["pos"][2]) for f in data["furniture"]]:
            r = solid["rect"]
            if (r[0] - 0.5 < pos[0] < r[2] + 0.5 and r[1] - 0.5 < pos[1] < r[3] + 0.5
                    and solid["floor"] - 0.1 < pos[2] < solid["floor"] + solid["height"]):
                return solid["id"]
        for name, x in steps:
            r = x["r"]
            if (x["lo"] - 0.1 < pos[2] + 0.5 < x["hi"]
                    and r[0] - 0.5 < pos[0] < r[2] + 0.5 and r[1] - 0.5 < pos[1] < r[3] + 0.5):
                return name
        return None

    for i, pickup in enumerate(data["pickups"], 1):
        who = f"pickup {i} ({pickup['type']})"
        if not any(_standing_in(a, pickup["pos"]) for a in data["areas"]):
            out.append(f"{who}: is not on the floor of any area")
        elif blocked_by(pickup["pos"]):
            out.append(f"{who}: is inside {blocked_by(pickup['pos'])}")
    places = [p["pos"] for p in data["pickups"]]
    if len(places) < STATIONS:
        out.append(f"stations: only {len(places)}; at least {STATIONS}, so nobody can hold one spot all match")
    spots, lairs = {}, set()
    for i, spawn in enumerate(data["spawns"], 1):
        who = f"spawn {i} ({spawn['team']})"
        spots.setdefault((spawn["team"], spawn["spot"]), []).append(spawn["pos"])
        x, y, z = spawn["pos"]
        where = [a for a in data["areas"] if _standing_in(a, spawn["pos"])]
        if not where:
            out.append(f"{who}: at ({_m(x)}, {_m(y)}, {_m(z)}) is not on the floor of any area")
        elif blocked_by(spawn["pos"]):
            out.append(f"{who}: is inside {blocked_by(spawn['pos'])}")
        elif spawn["team"] == "vampire" and where[0]["kind"] not in ("outside", "crypt"):
            out.append(f"{who}: is in {where[0]['id']}; vampires invade, so they start outside the castle or in its catacombs")
        elif spawn["team"] == "human" and where[0]["kind"] in ("outside", "crypt"):
            out.append(f"{who}: is in {where[0]['id']}; humans defend, so they start inside the castle")
        elif spawn["team"] == "human" and where[0]["roof"]:
            out.append(f"{who}: is in {where[0]['id']}, under a roof; bots stay where they start and vampires don't get in, "
                       f"so humans start in a yard")
        if where and spawn["team"] == "vampire":
            lairs.add(where[0]["kind"])
    for team in TEAMS:
        mine = {spot: pts for (t, spot), pts in spots.items() if t == team}
        if len(mine) < SPOTS:
            out.append(f"{team} start spots: {len(mine)}; each team needs {SPOTS} different ones")
        for spot, pts in mine.items():
            if len(pts) < TEAM_SIZE:
                out.append(f"{team} start spot {spot}: only {len(pts)} start points; a team is "
                           f"{TEAM_SIZE}")
    if lairs < {"outside", "crypt"}:
        out.append("vampire start spots: some must be outside the castle and some in its catacombs")
    listed = list(spots.items())
    for i, ((team, spot), pts) in enumerate(listed):
        for (team2, spot2), pts2 in listed[i + 1:]:
            gap = min(math.dist(p, q) for p in pts for q in pts2)
            need = ENEMY_GAP if team != team2 else TEAM_GAP
            if gap < need:
                out.append(f"{team} start spot {spot}: only {_m(gap)} m from {team2} start spot "
                           f"{spot2}; at least {_m(need)}")
    return out


def _check_stations(data, areas):
    """Whoever heals stands still for a while: wall behind them, stone on both sides and something overhead."""
    out = []
    things = data["solids"] + [dict(f, floor=f["pos"][2]) for f in data["furniture"]]
    for i, p in enumerate(data["pickups"], 1):
        who, area, r = f"pickup {i} ({p['type']})", areas[p["area"]], p["rect"]
        x, y, z = p["pos"]
        fx, fy = round(math.cos(math.radians(p["yaw"]))), round(math.sin(math.radians(p["yaw"])))
        if not _standing_in(area, p["pos"]):
            out.append(f"{who}: doesn't stand in {area['id']}")
            continue
        if area["roof"] and area["kind"] != "crypt":
            out.append(f"{who}: is in {area['id']}, under a roof; who holds that room never has to leave it. "
                       f"Stations stand in the yards and in the catacombs")
        half, deep = abs(fy) * (r[2] - r[0]) / 2 + abs(fx) * (r[3] - r[1]) / 2, abs(fx) * (r[2] - r[0]) / 2 + abs(fy) * (r[3] - r[1]) / 2
        back = [[x - fx * deep + abs(fy) * s, y - fy * deep + abs(fx) * s] for s in (-half, 0, half)]
        if max(min(_point_to_segment(q, a, b) for a, b in _edges(area["polygon"])) for q in back) > 0.1:
            out.append(f"{who}: its back must be against a wall")
            continue

        def stone(q, lo, hi):
            return not inside(area["polygon"], q) or any(
                s["rect"][0] <= q[0] <= s["rect"][2] and s["rect"][1] <= q[1] <= s["rect"][3]
                and s["floor"] <= z + lo and s["floor"] + s["height"] >= z + hi for s in data["solids"])

        me = [x + fx * 0.9, y + fy * 0.9]
        for side in (-1, 1):
            if not any(stone([me[0] + abs(fy) * side * k / 10, me[1] + abs(fx) * side * k / 10], 0, 2)
                       for k in range(int(SHELTER * 10) + 1)):
                out.append(f"{who}: open on one side; stone must shield whoever heals there from both sides")
        if not area["roof"] and not any(s["floor"] >= z + 2.5 and s["rect"][0] <= me[0] <= s["rect"][2]
                                        and s["rect"][1] <= me[1] <= s["rect"][3] for s in data["solids"]):
            out.append(f"{who}: open from above; vampires dive, so it needs a roof")
        front = [r[0] + min(fx, 0) * 1.2, r[1] + min(fy, 0) * 1.2, r[2] + max(fx, 0) * 1.2, r[3] + max(fy, 0) * 1.2]
        for s in things:
            if _apart(front, s["rect"]) < -1e-6 and s["floor"] < z + 2 and s["floor"] + s["height"] > z:
                out.append(f"{who}: {s['id']} is in front of it")
        for link in _links_of(data, area["id"]):
            if any(_apart(r, b["r"]) < EXPOSED and b["lo"] < z + 2 and b["hi"] > z for b in landings(link)):
                out.append(f"{who}: too near {link['id']}")
        for window in data["windows"]:
            at = window["pos"]
            if window["area"] == area["id"] and _apart(r, [*at, *at]) < EXPOSED:
                out.append(f"{who}: too near {window['id']}")
    return out


def _check_reasons(data, areas):
    """Stations are the reason to move about: none where a team starts, some a short run away, and enough of them where
    both teams get to about equally fast, each a short run from the next."""
    out, walks, fair = [], _from_starts(data), 0
    spots = [(team, spot, walk) for team in TEAMS for spot, walk in walks[team].items()]
    for i, p in enumerate(data["pickups"], 1):
        way = {(team, spot): walk(p["area"], p["pos"]) for team, spot, walk in spots}
        for (team, spot), m in way.items():
            if m < AWAY:
                out.append(f"pickup {i} ({p['type']}): {team} start spot {spot} is only {_m(m)} m away on foot; at least {_m(AWAY)}, "
                           f"or that team never has to leave")
        near = [min((m for (t, _), m in way.items() if t == team), default=math.inf) for team in TEAMS]
        fair += areas[p["area"]]["floor"] >= 0 and max(near) <= FAIR * min(near)
        walk = on_foot(data, p["area"], p["pos"])
        following = min((walk(q["area"], q["pos"]) for q in data["pickups"] if q is not p), default=math.inf)
        if following > NEXT:
            out.append(f"{p['area']}: from its station the next one is {_m(following)} m away on foot; at most {_m(NEXT)}")
    for team, spot, walk in spots:
        close = [p for p in data["pickups"] if walk(p["area"], p["pos"]) <= TRIP]
        if team == "human" and len(close) < CHOICE:
            out.append(f"human start spot {spot}: only {len(close)} stations within {_m(TRIP)} m on foot; at least {CHOICE}")
    if fair < CONTESTED:
        out.append(f"stations: only {fair} above ground that both teams get to about equally fast; at least {CONTESTED}, or the teams don't meet there")
    return out


def _check_furniture(data, areas):
    """Every piece stands in its room, clear of doors, stairs, stone and other pieces."""
    out, doors, steps = [], [], []
    for link in data["links"]:
        doors += [(link["id"], x) for x in landings(link)]
        if link["type"] == "stairs":
            steps += [(link["id"], x) for x in link_boxes(link)]
    stone = [(s["id"], {"r": s["rect"], "lo": s["floor"], "hi": s["floor"] + s["height"]}) for s in data["solids"]]
    stone += [(f"pickup {i}", {"r": p["rect"], "lo": p["pos"][2], "hi": p["pos"][2] + p["height"]})
              for i, p in enumerate(data["pickups"], 1)]
    for piece in data["furniture"]:
        who, area, r = piece["id"], areas[piece["area"]], piece["rect"]
        lo, hi = piece["pos"][2], piece["pos"][2] + piece["height"]
        if abs(lo - area["floor"]) > ON or not any(_apart(r, q) <= -min(r[2] - r[0], r[3] - r[1]) + 1e-6
                                                   for q in rects(area["polygon"])):
            out.append(f"{who}: doesn't stand in {area['id']}")
        for name, x in doors + steps + stone:
            if _apart(r, x["r"]) < -1e-6 and x["lo"] < hi - 1e-6 and x["hi"] > lo + 1e-6:
                out.append(f"{who}: stands in the way of {name}")
        stone.append((who, {"r": r, "lo": lo, "hi": hi}))
    return out


def _check_grapples(data, areas):
    """Points for the grappling hook: over a drop, next to an open floor that isn't too high."""
    out = []
    for point in data["grapples"]:
        who, area, hook, land = point["id"], areas[point["area"]], point["hook"], point["land"]
        if not _standing_in(area, land):
            out.append(f"{who}: its landing place is not on the floor of {area['id']}")
        elif area["floor"] > GRAPPLE_TOP:
            out.append(f"{who}: leads to {area['id']}; {_m(GRAPPLE_TOP)} m is the highest a grappling hook may reach")
        elif inside(area["polygon"], hook) or math.dist(hook[:2], land[:2]) > 3 or not 0.5 < hook[2] - land[2] < 3:
            out.append(f"{who}: its hook must hang just outside {area['id']}, 0.5 to 3 m above its floor")
    if len(data["grapples"]) < GRAPPLES:
        out.append(f"grapples: only {len(data['grapples'])}; at least {GRAPPLES}, so the Scout's hook is of use")
    return out


def main(argv):
    args = argv[1:]
    loaded = bool(args) and args[0] == "--loaded"
    if loaded:
        args = args[1:]
    if len(args) > 1 or (args and args[0].startswith("-")):
        print("usage: layout.py [--loaded] [layout.json]", file=sys.stderr)
        return 2
    try:
        data = load(args[0] if args else DEFAULT)
    except (OSError, ValueError) as e:
        print(f"layout: {e}", file=sys.stderr)
        return 1
    if loaded:
        print(json.dumps(data, indent=1))
        return 0
    problems = check(data)
    print("\n".join(problems) if problems else "ok")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
