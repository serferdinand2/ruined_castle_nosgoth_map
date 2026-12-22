#!/usr/bin/env python3
"""Turn a layout into Unreal's map text (T3D), for the editor's MAP IMPORT.

    python3 tools/make_t3d.py layout/testroom.json 64 > room.t3d
    python3 tools/make_t3d.py layout/castle.json 64 --modelled [build/blocks.json] > castle.t3d
    python3 tools/make_t3d.py layout/castle.json 64 --light > light.t3d
    python3 tools/make_t3d.py --place build/models/models.json > models.t3d
    python3 tools/make_t3d.py layout/castle.json --rules > rules.json     the rules of the walls that break, for tools/kismet.py

The number is the length of a metre in Unreal units.

Solid boxes become additive brushes. Every staircase gets its steps and one
blocking ramp over their edges, so nobody trips. Lamps become movable
point lights, because those shine without a lighting build; with --modelled they are
fixed ones, which the editor bakes. Start points are copied.

--modelled leaves out blocks and steps, because tools/game_mesh.js makes models
of them, and puts an invisible wall along the rim of the cliff. A door marked breakable gets
stone in it that a charging Tyrant breaks (see breakables() and rules()). It leaves out
the lamps too: --light gives those, for after the walking map. --place puts the
models into the map. With --modelled come the unseen blocks that bodies bump into
(tools/game_blocks.js), in the same file: after two big imports in a row the editor
asks whether it may deselect so many actors.

A layout is in metres with x = east, y = north and z = up. Unreal's y axis runs
the other way round, so north is -y there.
"""
import json
import math
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import layout  # noqa: E402
import solid  # noqa: E402
import lamps  # noqa: E402
import sorter  # noqa: E402
import walks  # noqa: E402

STEP = 0.25           # metres, the highest step of a staircase
SLAB = layout.SLAB    # thickness of a staircase with open space below
ABOVE_FLOOR = 80.0    # Unreal units between the floor and a start point: it marks the middle of a body
TURN = 65536          # Unreal's full circle
LIT = 0xE00           # a polygon that accepts lamps, live lights and a light map; with 0 it stays black
HALF_STEP = 0.1       # metres, half of STEP_RISE in game_mesh.js
PROUD = 1 / 64        # metres that unseen blocks stand out of the models, see tools/game_blocks.js
RIM_WALL = (-40, 300) # metres, from where to where the invisible wall along the cliff goes
TEAMS = {"human": 0, "vampire": 1}   # the game's numbers
BREAK_SPEED = 700     # units a second through the wall: a charging Tyrant does 1035 there, somebody walking 441 (measured in the game)
BREAK_STONE = "rubble"   # the stone of a wall that breaks, as in tools/game_breakable.js
BREAK_LIGHT = 64          # light points of the stone's light map: 32 fit a door 3 m wide at the walls' 3 a metre
RECESS, INTO = 0.1, 0.05 # metres, as there: the stone stands back from both faces of the wall and reaches into the wall round the door
ZONE, ZONE_HIGH = 1.2, 3 # metres in front of each face, and up, where the speed is taken: a Tyrant who starts inside breaks nothing


def convert(data, units_per_metre, modelled=False):
    """The T3D text of a layout: its `solids`, the stairs among its `links`, its `lights`, `sky`, `sun` and `spawns`.

    modelled: the blocks and steps come as models, see place().
    """
    scale = units_per_metre
    out = ["Begin Map Name=castle_art_p", "   Begin Level NAME=PersistentLevel"]
    count = 0

    def add(cls, faces, **more):
        nonlocal count
        count += 1
        out.extend(_brush(cls, count, faces, scale, **more))

    for solid in [] if modelled else data.get("solids") or []:
        x0, y0, x1, y1 = solid["rect"]
        add("Brush", _prism([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], solid["floor"], solid["floor"] + solid["height"]))
    for link in data.get("links") or []:
        if link["type"] != "stairs":
            continue
        for p, q in zip(link["points"], link["points"][1:]):
            if abs(p[2] - q[2]) < 1e-6:
                continue
            low, high = (p, q) if p[2] < q[2] else (q, p)
            if modelled:    # the steps of the models stand out of the slope by half a step
                low, high = ([x, y, z + HALF_STEP] for x, y, z in (low, high))
            else:
                for step in _steps(low, high, link["width"], link.get("under", "solid")):
                    add("Brush", step)
            add("BlockingVolume", _ramp(low, high, link["width"] + (2 * PROUD if modelled else 0), SLAB if modelled else None))

    if modelled and data.get("plateau"):
        rim = data["plateau"]["outline"]        # anticlockwise, so the valley is on the right
        for (ax, ay), (bx, by) in zip(rim, rim[1:] + rim[:1]):
            ux, uy = _unit([bx - ax, by - ay])
            add("BlockingVolume", _prism([(ax, ay), (ax + uy, ay - ux), (bx + uy, by - ux), (bx, by)], *RIM_WALL))

    if modelled and data.get("areas"):
        for part in walks.walks(data):
            box = part["box"]
            add("TriggerVolume", _prism([(box[0], box[1]), (box[2], box[1]), (box[2], box[3]), (box[0], box[3])], *walks.HEIGHTS))
            volume = count
            for i, seed in enumerate(part["seeds"]):
                count += 1
                cls, (x, y, z) = "PylonSeed" if i else "Pylon", seed["pos"]
                out += [f"      Begin Actor Class={cls} Name={cls}_{count} Archetype={cls}'Engine.Default__{cls}'",
                        # Recast: the editor's second way to make a walking map, in large pieces. The first way made 6158 for the castle,
                        # and the game's route finder gives up after 1024 (dev/nav/routes.py), so bots didn't find any stairs
                        *([] if i else [f"         ExpansionVolumes(0)=TriggerVolume'TriggerVolume_{volume}'", "         bUseRecast=True"]),
                        f"         Location={_place((x * scale, -y * scale, z * scale + (walks.HINT if i else walks.PROBE)))}", "      End Actor"]

    for rack in data.get("pickups") or [] if modelled else []:
        # the game's healing station stands here, from another file (tools/borrow.py): bots go round it. Nothing solid of
        # ours covers it (tools/game_blocks.js)
        if rack.get("rect"):
            x0, y0, x1, y1 = rack["rect"]
            add("PathBlockingVolume", _prism([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], rack["pos"][2], rack["pos"][2] + rack["height"]))

    for b in breakables(data) if modelled else []:     # a door full of stone that a charging Tyrant breaks open
        name, (cx, cy, z), height = b["name"], b["centre"], b["link"]["height"]
        def box(c, s):
            return [(cx + i * c * b["across"][0] + j * s * b["along"][0], cy + i * c * b["across"][1] + j * s * b["along"][1])
                    for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        half, shut = b["link"]["width"] / 2, _prism(box(b["thick"] / 2 - RECESS + PROUD, b["link"]["width"] / 2 + INTO), z, z + height)
        add("DynamicBlockingVolume", shut, extra=[f'Tag="{name}_block"'])
        # the walking map leaves the door out, so bots don't walk into the stone (and don't use the hole later either): the
        # game's obstacle that cuts the walking map while it runs (NavMeshObstacle) crashes Nosgoth when the map loads
        add("PathBlockingVolume", shut, extra=[f'Tag="{name}_paths"'])
        add("TriggerVolume", _prism(box(b["thick"] / 2 + ZONE, half + 0.5), z, z + ZONE_HIGH), extra=[f'Tag="{name}_zone"'])
        at = (cx * scale, -cy * scale, z * scale)
        for part, hidden in (("wall", False), ("rubble", True)):
            count += 1
            out.extend(_shown(count, f"{name}_{part}", at, hidden))

    def add_light(cls, part, light, place, *extra, turn=None):
        """`cls` is a light that shines without a lighting build; the castle takes its fixed sister, to bake."""
        nonlocal count
        if modelled:
            cls = cls.replace("Movable", "").replace("Toggleable", "")
        count += 1
        red, green, blue = light["color"]
        name = f"{part}_{count}"
        out.extend([f"      Begin Actor Class={cls} Name={cls}_{count} Archetype={cls}'Engine.Default__{cls}'",
                    f"         Begin Object Class={part} Name={part}0 ObjName={name} Archetype={part}'Engine.Default__{cls}:{part}0'",
                    *(f"            {line}" for line in extra),
                    f"            Brightness={light['brightness']:.6f}",
                    f"            LightColor=(B={blue},G={green},R={red},A=0)",
                    f'            Name="{name}"',
                    "         End Object",
                    f"         LightComponent={part}'{name}'",
                    f"         Location={_place(place)}",
                    *([f"         Rotation={_turn(*turn)}"] if turn else []),
                    "      End Actor"])

    fires = lamps.lamps(data) if modelled and data.get("areas") else []
    for lamp in (data.get("lights") or []) + fires:
        x, y, z = lamp["pos"]
        add_light("PointLightMovable", "PointLightComponent", lamp, (x * scale, -y * scale, z * scale),
                  f"Radius={lamp['radius'] * scale:.6f}")
    if data.get("sky"):
        add_light("SkyLightToggleable", "SkyLightComponent", data["sky"], (0, 0, 0))
    if data.get("sun"):
        add_light("DirectionalLightToggleable", "DirectionalLightComponent", data["sun"], (0, 0, 100 * scale),
                  turn=(data["sun"]["pitch"], data["sun"]["yaw"]))
    spawns = data.get("spawns") or []
    if modelled and len({s["team"] for s in spawns}) == 2:
        plan, spawns = sorter.sorter(spawns), []
        shafts = plan["shafts"]
        holes = [h for s in shafts for h in s["open"]]
        x0, y0, x1, y1 = [side(h["rect"][i] for h in holes) + more for i, (side, more) in enumerate(((min, -1), (min, -1), (max, 1), (max, 1)))]

        def block(rect, floor, top):
            return _prism([(rect[0], rect[1]), (rect[2], rect[1]), (rect[2], rect[3]), (rect[0], rect[3])], floor, top)

        # without flags a polygon takes no light, so the shafts are black
        add("Brush", block([x0, y0, x1, y1], min(h["floor"] for h in holes) - 1, max(h["top"] for h in holes) + 1), flags=0)
        for hole in holes:
            add("Brush", block(hole["rect"], hole["floor"], hole["top"]), flags=0, cut=True)
        for shaft in shafts:
            top, foot = shaft["slope"]
            add("BlockingVolume_Team_K", _ramp(foot, top, 2 * sorter.HALL))            # blocks humans unless told otherwise
            gate = shaft["gate"]
            add("BlockingVolume_Team_K", block(gate["rect"], gate["floor"], gate["top"]), extra=[f"TeamToBlock={TEAMS['vampire']}"])
            spawns.append({"pos": shaft["start"], "yaw": 90, "team": "human"})          # the game lets both teams use them

        def add_teleporter(pos, yaw, *extra):
            nonlocal count
            count += 1
            x, y, z = pos
            out.extend([f"      Begin Actor Class=Teleporter Name=Teleporter_{count} Archetype=Teleporter'Engine.Default__Teleporter'",
                        f"         Begin Object Class=CylinderComponent Name=CollisionCylinder ObjName=CylinderComponent_{count} "
                        "Archetype=CylinderComponent'Engine.Default__Teleporter:CollisionCylinder'",
                        f"            CollisionHeight={sorter.HALF * scale:.6f}",
                        f"            CollisionRadius={sorter.REACH * scale:.6f}",
                        f'            Name="CylinderComponent_{count}"',
                        "         End Object",
                        f"         CylinderComponent=CylinderComponent'CylinderComponent_{count}'",
                        f"         CollisionComponent=CylinderComponent'CylinderComponent_{count}'",
                        f"         Location={_place((x * scale, -y * scale, z * scale))}",
                        f"         Rotation={_turn(0, yaw)}",
                        *(f"         {line}" for line in extra),
                        "      End Actor"])

        for shaft in shafts:      # the engine adds half a turn on the way through
            for port in shaft["teleporters"]:
                add_teleporter(port["pos"], 270, f'URL="{port["to"]}"')
        for place in plan["places"]:
            x, y, z = place["pos"]
            add_teleporter((x, y, z + ABOVE_FLOOR / scale), place["yaw"], f'Tag="{place["tag"]}"')
    for spawn in spawns:
        count += 1
        x, y, z = spawn["pos"]
        out += [f"      Begin Actor Class=PlayerStart Name=PlayerStart_{count} Archetype=PlayerStart'Engine.Default__PlayerStart'",
                f"         Location={_place((x * scale, -y * scale, z * scale + ABOVE_FLOOR))}",
                f"         Rotation={_turn(0, spawn['yaw'])}",
                f"         TeamIndex={TEAMS[spawn['team']]}",
                "      End Actor"]
    out += ["   End Level", "   Begin Surface", "   End Surface", "End Map"]
    return "\n".join(out) + "\n"


def breakables(data):
    """The doors marked breakable, in order, as tools/game_breakable.js finds them: name, link, the middle of the door on the
    floor, and which way is through the wall (across) and along it."""
    out = []
    for link in data.get("links") or []:
        if link["type"] != "door" or not link.get("breakable"):
            continue
        (ax, ay, az), (bx, by, _) = link["points"][0], link["points"][-1]
        thick = math.hypot(bx - ax, by - ay)
        across = ((bx - ax) / thick, (by - ay) / thick)
        out.append({"name": f"break_{len(out)}", "link": link, "centre": ((ax + bx) / 2, (ay + by) / 2, az),
                    "across": across, "along": (-across[1], across[0]), "thick": thick})
    return out


def rules(data):
    """The rules (tools/kismet.py) of the doors that break: somebody fast enough through the wall in the zone, and the stone
    is gone, bodies get through, and the rubble lies there."""
    out = []
    for b in breakables(data):
        n, (ux, uy) = b["name"], b["across"]
        if min(abs(ux), abs(uy)) > 1e-9:
            raise ValueError(f"{b['link']['id']}: a wall that breaks must run north-south or east-west")
        out.append({"when": "touched", "of": f"{n}_zone", "faster than": BREAK_SPEED, "across": "x" if abs(ux) > abs(uy) else "y",
                    "do": [{"hide": f"{n}_wall"}, {"pass": f"{n}_wall"}, {"off": f"{n}_block"}, {"show": f"{n}_rubble"}]})
    return out


def _shown(number, mesh, at, hidden):
    """A model that can change while the game runs (an InterpActor). Shown at first: its light baked like the walls' (lit
    only as a body is, it stood almost black in its arch, like an open door). hidden: unseen at first, never in anybody's
    way, and lit as a body is: baked, it would darken the floor before it is there."""
    light, part = f"DynamicLightEnvironmentComponent_{number}", f"StaticMeshComponent_{number}"
    loose = ["CollideActors=False", "BlockActors=False", "BlockZeroExtent=False", "BlockNonZeroExtent=False", "BlockRigidBody=False"]
    baked = ["bUsePrecomputedShadows=True", "bOverrideLightMapRes=True", f"OverriddenLightMapRes={BREAK_LIGHT}"]
    return [f"      Begin Actor Class=InterpActor Name=InterpActor_{number} Archetype=InterpActor'Engine.Default__InterpActor'",
            f"         Begin Object Class=DynamicLightEnvironmentComponent Name=MyLightEnvironment ObjName={light} "
            "Archetype=DynamicLightEnvironmentComponent'Engine.Default__InterpActor:MyLightEnvironment'",
            f'            Name="{light}"', "         End Object",
            f"         Begin Object Class=StaticMeshComponent Name=StaticMeshComponent0 ObjName={part} "
            "Archetype=StaticMeshComponent'Engine.Default__InterpActor:StaticMeshComponent0'",
            f"            StaticMesh=StaticMesh'castle_art_p.{mesh}'", f"            Materials(0)=MaterialInstanceConstant'M_{BREAK_STONE}'",
            f"            LightEnvironment=DynamicLightEnvironmentComponent'{light}'",
            *(f"            {line}" for line in (loose if hidden else baked)), f'            Name="{part}"', "         End Object",
            f"         LightEnvironment=DynamicLightEnvironmentComponent'{light}'",
            f"         StaticMeshComponent=StaticMeshComponent'{part}'", f"         CollisionComponent=StaticMeshComponent'{part}'",
            f"         Components(0)=DynamicLightEnvironmentComponent'{light}'", f"         Components(1)=StaticMeshComponent'{part}'",
            *(["         bHidden=True", "         bCollideActors=False", "         bBlockActors=False"] if hidden else []),
            f"         Location={_place(at)}", f'         Tag="{mesh}"', "      End Actor"]


def place(models, package="castle_art_p"):
    """The T3D text that puts the models of `package` where they were made.

    A model of the preview's scene stands in each of its `places`, and nobody bumps into it: that's what the
    boxes are for, which get invisible then.
    """
    out, number = [f"Begin Map Name={package}", "   Begin Level NAME=PersistentLevel"], 1000
    furnished = any(model.get("scene") for model in models)
    for model in models:
        home, cls = ("BCMPGame", "NoClimbStaticMeshActor_K") if model.get("smooth") else ("Engine", "StaticMeshActor")
        look, loose = [f"            StaticMesh=StaticMesh'{package}.{model['name']}'"], model.get("backdrop") or model.get("scene")
        if model.get("stone"):
            look.append(f"            Materials(0)=MaterialInstanceConstant'M_{model['stone']}'")
        if furnished and model.get("surface") == "box":
            look += ["            HiddenGame=True", "            CastShadow=False", "            bAcceptsLights=False"]
        elif model.get("light") is not None:
            look += ["            bOverrideLightMapRes=True", f"            OverriddenLightMapRes={model['light']}"]
        if model.get("backdrop") or model.get("glow"):
            look += ["            CastShadow=False", "            bAcceptsLights=False"]
        if loose:
            look += ["            CollideActors=False", "            BlockActors=False", "            BlockRigidBody=False"]
        if model.get("reach"):
            far = min(200, 30 + 60 * model["reach"]) * 64       # metres to units: a candle up to 40 m away, a statue up to 150
            look += [f"            {key}={far:.6f}" for key in ("LDMaxDrawDistance", "CachedMaxDrawDistance")]
        for at in model.get("places") or [{"pos": (0, 0, 0)}]:
            part, where = f"StaticMeshComponent_{number}", [f"         Location={_place(at['pos'])}"]
            if any(round(v) for v in at.get("turn", ())):
                where.append("         Rotation=(Pitch={:d},Yaw={:d},Roll={:d})".format(*(round(v) for v in at["turn"])))
            if any(abs(v - 1) > 1e-4 for v in at.get("scale", ())):
                where.append("         DrawScale3D=(X={:.6f},Y={:.6f},Z={:.6f})".format(*at["scale"]))
            out += [f"      Begin Actor Class={cls} Name={cls}_{number} Archetype={cls}'{home}.Default__{cls}'",
                    f"         Begin Object Class=StaticMeshComponent Name=StaticMeshComponent0 ObjName={part} "
                    f"Archetype=StaticMeshComponent'{home}.Default__{cls}:StaticMeshComponent0'",
                    *look,
                    f'            Name="{part}"',
                    "         End Object",
                    *(["         bCollideActors=False"] if loose else []),
                    f"         StaticMeshComponent=StaticMeshComponent'{part}'",
                    f"         CollisionComponent=StaticMeshComponent'{part}'",
                    f"         Components(0)=StaticMeshComponent'{part}'",
                    *where,
                    "      End Actor"]
            number += 1
    for i, name in enumerate(solid.NAMES):      # solid.py needs these names in the map; notes don't reach the game
        out += [f"      Begin Actor Class=Note Name=Note_{i} Archetype=Note'Engine.Default__Note'", f'         Tag="{name}"', "      End Actor"]
    return "\n".join(out + ["   End Level", "End Map"]) + "\n"


def blocks(shapes, units_per_metre):
    """The T3D text of unseen blocks, each given by its faces in metres."""
    out = ["Begin Map Name=castle_art_p", "   Begin Level NAME=PersistentLevel"]
    for i, faces in enumerate(shapes):
        out += _brush("BlockingVolume", 100000 + i, faces, units_per_metre)      # far above the numbers that convert and place give
    return "\n".join(out + ["   End Level", "End Map"]) + "\n"


def joined(first, second):
    """Two map texts as one: the actors of both."""
    level = "Begin Level NAME=PersistentLevel\n"
    inside = second[second.index(level) + len(level):second.index("   End Level")]
    return first.replace("   End Level", inside + "   End Level", 1)


UP = 24000       # units: the castle is so high that the parts of the game's own maps lie far below it


def lift(text, up):
    """The same map text with every actor `up` units higher."""
    return re.sub(r"^(         Location=\(X=\S+?,Y=\S+?,Z=)([-\d.]+)\)", lambda m: f"{m[1]}{float(m[2]) + up:.6f})", text, flags=re.M)


ONE = re.compile(r"^      Begin Actor Class=(\w+) .*?^      End Actor\n", re.S | re.M)


def without_light(text):
    """The map text without its lamps, sun and sky light."""
    return ONE.sub(lambda m: "" if "Light" in m[1] else m[0], text)


def only_light(text):
    """The same map text with nothing but its lamps, sun and sky light."""
    return ONE.sub(lambda m: m[0] if "Light" in m[1] else "", text)


def _prism(base, low, high):
    """The faces of a block with upright sides over the outline `base`."""
    n = len(base)
    faces = [[(x, y, low) for x, y in base], [(x, y, high) for x, y in base]]
    for i in range(n):
        (ax, ay), (bx, by) = base[i], base[(i + 1) % n]
        faces.append([(ax, ay, low), (bx, by, low), (bx, by, high), (ax, ay, high)])
    return faces


def _run(low, high, width):
    """Length of a flight, and at(d, side): the plan point d metres up it, on its left (-1) or right (1)."""
    dx, dy = high[0] - low[0], high[1] - low[1]
    length = math.hypot(dx, dy)
    ux, uy = dx / length, dy / length
    return length, lambda d, side: (low[0] + ux * d + uy * side * width / 2, low[1] + uy * d - ux * side * width / 2)


def _steps(low, high, width, under):
    """The blocks of a flight. Their edges touch the ramp from below."""
    length, at = _run(low, high, width)
    rise = high[2] - low[2]
    n = math.ceil(rise / STEP)
    for i in range(1, n):
        a, b = length * i / n, length * (i + 1) / n
        top = low[2] + rise * i / n
        bottom = low[2] if under == "solid" else max(low[2], top - SLAB)
        yield _prism([at(a, -1), at(a, 1), at(b, 1), at(b, -1)], bottom, top)


def _ramp(low, high, width, thick=None):
    """The faces of the slope people walk on. `thick`: metres of it below the slope; a wedge down to its foot without.

    A wedge fills everything under a flight, also the headroom of a flight that runs below it.
    """
    length, at = _run(low, high, width)
    (ax, ay), (bx, by), (cx, cy), (dx, dy) = at(0, -1), at(0, 1), at(length, 1), at(length, -1)
    z0, z1 = low[2], high[2]
    if thick is None or thick >= z1 - z0:
        return [[(ax, ay, z0), (bx, by, z0), (cx, cy, z0), (dx, dy, z0)],
                [(ax, ay, z0), (bx, by, z0), (cx, cy, z1), (dx, dy, z1)],
                [(cx, cy, z0), (dx, dy, z0), (dx, dy, z1), (cx, cy, z1)],
                [(ax, ay, z0), (dx, dy, z0), (dx, dy, z1)],
                [(bx, by, z0), (cx, cy, z0), (cx, cy, z1)]]
    (ex, ey), (fx, fy) = (at(length * thick / (z1 - z0), side) for side in (-1, 1))     # where the underside meets the foot
    return [[(ax, ay, z0), (bx, by, z0), (fx, fy, z0), (ex, ey, z0)],
            [(ax, ay, z0), (bx, by, z0), (cx, cy, z1), (dx, dy, z1)],
            [(ex, ey, z0), (fx, fy, z0), (cx, cy, z1 - thick), (dx, dy, z1 - thick)],
            [(cx, cy, z1 - thick), (dx, dy, z1 - thick), (dx, dy, z1), (cx, cy, z1)],
            [(ax, ay, z0), (ex, ey, z0), (dx, dy, z1 - thick), (dx, dy, z1)],
            [(bx, by, z0), (fx, fy, z0), (cx, cy, z1 - thick), (cx, cy, z1)]]


def _minus(a, b):
    return [p - q for p, q in zip(a, b)]


def _dot(a, b):
    return sum(p * q for p, q in zip(a, b))


def _cross(u, v):
    return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]


def _unit(v):
    size = math.sqrt(_dot(v, v))
    return [p / size for p in v]


def _number(v):
    return f"{v + 0.0:+014.6f}"


def _triple(v):
    return ",".join(_number(round(p, 6) + 0.0) for p in v)


def _place(v):
    return "(X=%.6f,Y=%.6f,Z=%.6f)" % tuple(round(p, 6) + 0.0 for p in v)


def _turn(pitch, yaw):
    return f"(Pitch={round(pitch * TURN / 360)},Yaw={round(-yaw * TURN / 360)},Roll=0)"


def _brush(cls, number, faces, scale, flags=LIT, cut=False, extra=()):
    """The actor of one convex block; `faces` are lists of corners in metres, in any order round. cut: a hole instead."""
    faces = [[(x * scale, -y * scale, z * scale) for x, y, z in face] for face in faces]
    corners = [c for face in faces for c in face]
    at = [(min(c[i] for c in corners) + max(c[i] for c in corners)) / 2 for i in range(3)]
    distinct = set(corners)
    inside = [sum(c[i] for c in distinct) / len(distinct) - at[i] for i in range(3)]   # the block is convex
    out = [f"      Begin Actor Class={cls} Name={cls}_{number} Archetype={cls}'{'BCMPGame' if cls.endswith('_K') else 'Engine'}.Default__{cls}'"]
    if cls == "Brush":
        out.append(f"         CsgOper={'CSG_Subtract' if cut else 'CSG_Add'}")
    out += [f"         {line}" for line in extra]
    out += [f"         Begin Brush Name=Model_{number}", "            Begin PolyList"]
    for face in faces:
        face = [_minus(c, at) for c in face]
        normal = _unit(_cross(_minus(face[1], face[0]), _minus(face[2], face[0])))
        if _dot(normal, _minus(face[0], inside)) < 0:
            face, normal = face[::-1], [-p for p in normal]
        u = _unit(_cross([0, 0, 1], normal)) if abs(normal[2]) < 0.9 else [1.0, 0.0, 0.0]
        out += [f"               Begin Polygon Flags={flags}",
                f"                  Origin   {_triple(face[0])}",
                f"                  Normal   {_triple(normal)}",
                f"                  TextureU {_triple(u)}",
                f"                  TextureV {_triple(_cross(normal, u))}"]
        out += [f"                  Vertex   {_triple(c)}" for c in face]
        out.append("               End Polygon")
    out += ["            End PolyList", "         End Brush", f"         Brush=Model'Model_{number}'"]
    if cls != "Brush":
        out.append("         BrushColor=(B=0,G=0,R=255,A=255)")
    out += [f"         Location={_place(at)}", "      End Actor"]
    return out


def main(argv):
    if len(argv) == 2 and argv[1] == "--rules":
        sys.stdout.write(json.dumps(rules(layout.load(argv[0]))) + "\n")
    elif len(argv) == 2 and argv[0] == "--place":
        sys.stdout.write(lift(place(json.loads(Path(argv[1]).read_text())), UP))
    elif len(argv) == 2:
        sys.stdout.write(convert(layout.load(argv[0]), float(argv[1])))
    elif len(argv) == 3 and argv[2] in ("--modelled", "--light") or len(argv) == 4 and argv[2] == "--modelled":
        text = convert(layout.load(argv[0]), float(argv[1]), modelled=True)
        if len(argv) == 4:
            text = joined(text, blocks(json.loads(Path(argv[3]).read_text()), float(argv[1])))
        text = lift(text, UP)
        sys.stdout.write(only_light(text) if argv[2] == "--light" else without_light(text))
    else:
        print(__doc__, file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
