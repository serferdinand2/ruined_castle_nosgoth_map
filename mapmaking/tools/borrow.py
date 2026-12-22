#!/usr/bin/env python3
"""The part of the castle that is made of the game's own things: healing stations, ropes, furniture.

    python3 tools/borrow.py <empty map.upk> <out.upk> <layout.json> <units in a metre> <units up> [fires.json]

It holds no copy of them, only their names. The game finds them in memory, because the castle loads the part
of an original map they come from first (tools/world.py).

A thing is {"model": "OP_Props.Meshes.RopeHanging_02", "pos": [x, y, z], "yaw": turn, "scale": 1} in the game's units,
or {"class": "AmmoHealthPickup_K", "archetype": "LevelArchetypes.SupplyRack", "pos": ..., "yaw": ...}, which may "set" properties
that differ from the original's: {"MinimapSize": 14336.0, "bFollowPlayer": True, "MinimapTexture": "Texture2D'castle_art_p.plan_map'"},
or {"fog": {"height": z, "density": ..., "falloff": ..., "most": ..., "start": ..., "color": [r, g, b], "light": [r, g, b]}},
or {"emitter": "Ability_AlchemistFireWall.FX.VampireFire_PS", "pos": ..., "scale": ...}: a moving effect of the game, such as a flame.
"""
import json
import math
import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from mapfile import ACTOR, MapFile  # noqa: E402

STATE = 26                  # an actor's properties begin behind the state of its script and its number
SEEN = 0x00050001           # flags of a part that only a computer with a screen needs
ACTORS = 12                 # where a level lists its actors: owner, how many, and then each


def build(data, package, wanted):
    m = MapFile(data)
    m.rename(next(name for cls, name in m.package.exports if cls == "Package"), package)
    level = m.find("Level")
    mesh_actor = m.use("Core", "Class", "Engine.StaticMeshActor")
    original = m.use("Engine", "StaticMeshActor", "Engine.Default__StaticMeshActor", m.use("Core", "Package", "Engine"))
    part = m.use("Engine", "StaticMeshComponent", "Engine.Default__StaticMeshActor.StaticMeshComponent0", original)
    part_class = m.use("Core", "Class", "Engine.StaticMeshComponent")

    def place(thing, tag):
        out = m.prop("Location", "StructProperty", struct.pack("<3f", *thing["pos"]), "Vector")
        if thing.get("yaw"):
            out += m.prop("Rotation", "StructProperty", struct.pack("<3i", 0, int(thing["yaw"]), 0), "Rotator")
        if thing.get("scale", 1) != 1:
            out += m.prop("DrawScale", "FloatProperty", struct.pack("<f", thing["scale"]))
        return out + m.prop("Tag", "NameProperty", m.name(tag)) + m.none()

    def values(wanted):
        """Properties as the game stores them: a number, a switch, or Class'Package.Name' of something that is in memory."""
        out = b""
        for key, value in wanted.items():
            if isinstance(value, bool):
                out += m.prop(key, "BoolProperty", value)
            elif isinstance(value, str):
                cls, path = value.rstrip("'").split("'")
                out += m.ref(key, m.use("Engine", cls, path))
            else:
                out += m.prop(key, "FloatProperty", struct.pack("<f", value))
        return out

    def state(cls):
        return struct.pack("<3i", cls, cls, -1) + bytes(6) + struct.pack("<i", -1) + struct.pack("<i", m.number())

    made = []
    for i, thing in enumerate(wanted):
        if "fog" in thing:
            fog, cls = thing["fog"], m.use("Core", "Class", "Engine.ExponentialHeightFog")
            home = m.use("Engine", "ExponentialHeightFog", "Engine.Default__ExponentialHeightFog", m.use("Core", "Package", "Engine"))
            colour = lambda key, c: m.prop(key, "StructProperty", bytes([c[2], c[1], c[0], 255]), "Color")
            numbers = {"FogDensity": fog["density"], "FogHeightFalloff": fog["falloff"], "FogMaxOpacity": fog["most"], "StartDistance": fog["start"]}

            def body(me, fog=fog, i=i):
                inner = m.add(m.use("Core", "Class", "Engine.ExponentialHeightFogComponent"), me, f"ExponentialHeightFogComponent_{i}",
                              struct.pack("<2i", 0, m.number()) + b"".join(m.prop(k, "FloatProperty", struct.pack("<f", v)) for k, v in numbers.items())
                              + colour("OppositeLightColor", fog["color"]) + colour("LightInscatteringColor", fog["light"]) + m.none(),
                              m.use("Engine", "ExponentialHeightFogComponent", "Engine.Default__ExponentialHeightFog.HeightFogComponent0", home), SEEN)
                return state(cls) + m.ref("Component", inner) + place({"pos": [0, 0, fog["height"]]}, "ExponentialHeightFog")
            made.append(m.add(cls, level + 1, f"ExponentialHeightFog_{i}", body, flags=ACTOR))
        elif "emitter" in thing:
            emitter = m.use("Core", "Class", "Engine.Emitter")
            home = m.use("Engine", "Emitter", "Engine.Default__Emitter", m.use("Core", "Package", "Engine"))

            def body(me, thing=thing, i=i):
                effect = m.use("Engine", "ParticleSystem", thing["emitter"])
                inner = m.add(m.use("Core", "Class", "Engine.ParticleSystemComponent"), me, f"ParticleSystemComponent_{i}",
                              struct.pack("<2i", 0, m.number()) + m.ref("Template", effect) + m.none(),
                              m.use("Engine", "ParticleSystemComponent", "Engine.Default__Emitter.ParticleSystemComponent0", home), SEEN)
                return state(emitter) + m.ref("ParticleSystemComponent", inner) + place(thing, "Emitter")
            made.append(m.add(emitter, level + 1, f"Emitter_{i}", body, flags=ACTOR))
        elif "model" in thing:
            def body(me, thing=thing, i=i):
                mesh = m.use("Engine", "StaticMesh", thing["model"])
                inner = m.add(part_class, me, f"StaticMeshComponent_{i}", struct.pack("<2i", 0, m.number()) + m.ref("StaticMesh", mesh) + m.none() + bytes(4), part)
                return state(mesh_actor) + m.ref("StaticMeshComponent", inner) + m.ref("CollisionComponent", inner) + place(thing, "StaticMeshActor")
            made.append(m.add(mesh_actor, level + 1, f"StaticMeshActor_{i}", body, flags=ACTOR))
        else:
            cls = m.use("Core", "Class", "BCMPGame." + thing["class"])
            made.append(m.add(cls, level + 1, f"{thing['class']}_{i}", state(cls) + values(thing.get("set", {})) + place(thing, thing["class"]),
                              m.use("BCMPGame", thing["class"], thing["archetype"]), ACTOR))
    old = m.body(level)
    count, = struct.unpack_from("<i", old, ACTORS + 4)
    end = ACTORS + 8 + 4 * count
    m.change(level, old[:ACTORS + 4] + struct.pack("<i", count + len(made)) + old[ACTORS + 8:end] + struct.pack(f"<{len(made)}i", *made) + old[end:])
    return m.write()


# The game's healing station, measured in a match (bounds of its model, place of its flames): from its middle it reaches
# 40 units on its -x side, where the goods are that players walk up to, and 15 on its +x side, where the torches and the
# banner stand. So +x is its back.
BACK = 15                   # units from the middle of a healing station to its back
CLEAR = 19                  # units between its back and the wall. With its back at the wall the game never offered "Hold E": in one
                            # match 2 of 2 such stations did nothing and 5 of 5 that stood 10 to 96 units off it healed (2026-12-22)
PLAN = "castle_art_p.plan_map"   # the picture of the small map: tools/game_plan.js draws it, north up (planm_map is its mirror image)
RADAR_UNIT = 5000.0         # the game's own maps have RadarScale = MinimapSize / 5000
FOLLOW = 2500.0             # and FollowPlayerRange 2500: how far from the player the small map shows


# The game's flame for our fires. It moves, and it is one the game always has in memory (a burning vampire's), so that no other map
# has to be loaded for it: loading the effects of an original map cost a quarter of the frame rate, measured in the game.
FLAME = "Ability_AlchemistFireWall.FX.VampireFire_PS"
FLAME_WIDE, FLAME_HIGH = 0.35, 0.5      # metres, at its own size
FLAME_UP = 0.4              # it burns around its middle: so much of our fire's width over the fire's foot
SIZES = (0.8, 2.2)          # no fire of ours is smaller or bigger than this many times the game's flame


def things(layout, scale, up, fires=()):
    """What the layout asks for: healing stations with their backs near the wall, hooks for ropes, the small map, mist.
    fires: the fires of the scene (tools/game_scene.js), in metres."""
    out = []
    for rack in layout.get("pickups") or []:
        a = math.radians(rack["yaw"])
        ahead = [math.cos(a), math.sin(a)]
        x0, y0, x1, y1 = rack["rect"]
        deep = abs(ahead[0]) * (x1 - x0) / 2 + abs(ahead[1]) * (y1 - y0) / 2
        x, y = ((c - d * deep) * scale + d * (BACK + CLEAR) for c, d in zip(rack["pos"], ahead))
        out.append({"class": "AmmoHealthPickup_K", "archetype": "LevelArchetypes.SupplyRack", "pos": [x, -y, rack["pos"][2] * scale + up],
                    "yaw": 32768 - rack["yaw"] * 65536 // 360})     # its back, +x, points into the wall
    for hook in layout.get("grapples") or []:
        x, y, z = hook["hook"]
        out.append({"class": "GrapplePoint_K", "archetype": "BCMPGame.Default__GrapplePoint_K", "pos": [x * scale, -y * scale, z * scale + up]})
    if layout.get("radar"):      # the small map in the corner of the screen: which square of the ground its picture shows
        (x, y), side = layout["radar"]["centre"], layout["radar"]["size"] * scale
        out.append({"class": "RadarActor_K", "archetype": "BCMPGame.Default__RadarActor_K", "pos": [x * scale, -y * scale, up],
                    "set": {"MinimapSize": float(side), "RadarExtent": side / 2, "RadarScale": side / RADAR_UNIT, "MinimapRotation": 0.0,
                            "bFollowPlayer": True, "FollowPlayerRange": FOLLOW, "MinimapTexture": f"Texture2D'{PLAN}'"}})
    if layout.get("fog"):
        fog = layout["fog"]
        out.append({"fog": dict(fog, height=fog["height"] * scale + up, start=fog["start"] * scale)})
    for fire in fires:
        x, y, z = fire["pos"]
        out.append({"emitter": FLAME, "pos": [x * scale, -y * scale, (z + FLAME_UP * fire["wide"]) * scale + up],
                    "scale": min(SIZES[1], max(SIZES[0], fire["wide"] / FLAME_WIDE, fire["high"] / FLAME_HIGH))})
    return out


def main(argv):
    out, layout = Path(argv[1]), json.loads(Path(argv[2]).read_text())
    fires = json.loads(Path(argv[5]).read_text()) if len(argv) > 5 else []
    made = things(layout, float(argv[3]), float(argv[4]), fires)
    out.write_bytes(build(Path(argv[0]).read_bytes(), out.stem, made))
    print(f"{len(made)} things of the game, {len(fires)} of them flames")


if __name__ == "__main__":
    main(sys.argv[1:])
