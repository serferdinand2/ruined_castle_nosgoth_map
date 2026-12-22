"""Where fires burn in the castle: in every room, beside every way in, and a sickly glow in the catacombs."""
import math

import layout

# Fire with some green and blue in it: under [255, 150, 72] and [255, 118, 48] grey flagstones were pink and every room a darkroom.
FIRE, EMBER, GRAVE = [255, 170, 106], [255, 144, 84], [120, 200, 150]
APART = 11.0         # metres between the fires of a room
# The engine adds the fires up, and the light that the walls throw back about doubles it. Above 1 the stone loses its
# picture: halls went flat orange when the fires alone gave 2 and more. So the fires of a room are set to the strength at
# which its brightest spot gets PEAK from them, whatever their number and distance. At 0.5 the rooms were still three to
# ten times as light as in the preview; the crypts at 0.35 were as light as there.
PEAK = {"room": 0.4, "grave": 0.35}
DOOR = 0.6           # the strength of a torch beside a way in, which burns alone and in the open
REACH = 3.5          # metres that a room's fire shines beyond the corners of its part of the room


def _free(x, y, z, solids):
    return not any(s["rect"][0] - 0.2 < x < s["rect"][2] + 0.2 and s["rect"][1] - 0.2 < y < s["rect"][3] + 0.2
                   and s["floor"] - 0.2 < z < s["floor"] + s["height"] + 0.2 for s in solids)


def glow(fires, spot):
    """What fires add up to at a point, the way the engine dims a point light with distance."""
    total = 0
    for fire in fires:
        d2 = sum((a - b) ** 2 for a, b in zip(fire["pos"], spot)) / fire["radius"] ** 2
        total += fire["brightness"] * max(0, 1 - d2) ** 2
    return total


def spots(area):
    """Points of a room a metre apart: on its floor, at chest height and on its ceiling."""
    xs, ys = zip(*area["polygon"])
    for i in range(math.floor(min(xs)), math.ceil(max(xs))):
        for j in range(math.floor(min(ys)), math.ceil(max(ys))):
            if layout.inside(area["polygon"], [i + 0.5, j + 0.5]):
                for z in (0, 1.5, area["height"]):
                    yield i + 0.5, j + 0.5, area["floor"] + z


def lamps(data):
    """[{area, kind, pos, color, brightness, radius}], in metres"""
    out, areas = [], {a["id"]: a for a in data["areas"]}

    def fire(area, kind, x, y, z, color, brightness, radius, reach=(1.8, 1.8)):
        near = sorted(((ox * reach[0] / 4, oy * reach[1] / 4) for ox in range(-4, 5) for oy in range(-4, 5)), key=lambda o: math.hypot(*o))
        for ox, oy in near:       # out of a pillar or round a corner, if one is in the way
            if layout.inside(area["polygon"], [x + ox, y + oy]) and _free(x + ox, y + oy, z, data["solids"]):
                out.append({"area": area["id"], "kind": kind, "pos": [round(x + ox, 3), round(y + oy, 3), round(z, 3)],
                            "color": color, "brightness": brightness, "radius": radius})
                return

    for area in data["areas"]:
        if not area["roof"]:
            continue
        xs, ys = zip(*area["polygon"])
        x0, y0, w, h = min(xs), min(ys), max(xs) - min(xs), max(ys) - min(ys)
        nx, ny = max(1, math.ceil(w / APART - 0.2)), max(1, math.ceil(h / APART - 0.2))
        grave = area["kind"] == "crypt"
        for i in range(nx):
            for j in range(ny):
                color = GRAVE if grave else EMBER if (i + j) % 2 else FIRE
                fire(area, "room", x0 + w * (i + 0.5) / nx, y0 + h * (j + 0.5) / ny, area["floor"] + min(max(2.4, area["height"] * 0.62), 4.5),
                     color, 1.0, round(math.hypot(w / nx, h / ny) / 2 + REACH, 2),
                     (w / nx / 2, h / ny / 2))

    for area in data["areas"]:
        own = [lamp for lamp in out if lamp["area"] == area["id"]]
        if own:
            strength = PEAK["grave" if area["kind"] == "crypt" else "room"] / max(glow(own, spot) for spot in spots(area))
            for lamp in own:
                lamp["brightness"] = round(strength, 3)

    for link in data["links"]:
        ends = [areas[link["from"]], areas[link["to"]]]
        if link["type"] != "door" or bool(ends[0]["roof"]) == bool(ends[1]["roof"]):
            continue
        points = link["points"] if not ends[0]["roof"] else link["points"][::-1]
        area, (x, y, z), (ix, iy, _) = ends[0] if not ends[0]["roof"] else ends[1], points[0], points[1]
        d = math.hypot(x - ix, y - iy) or 1
        ux, uy = (x - ix) / d, (y - iy) / d         # out of the door
        side = link["width"] / 2 + 0.7
        fire(area, "door", x + ux * 0.8 - uy * side, y + uy * 0.8 + ux * side, z + 2.7, FIRE, DOOR, 9.0)
    return out
