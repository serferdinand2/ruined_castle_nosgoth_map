#!/usr/bin/env python3
"""The castle's stone for the game: pictures as .tga files, and materials as a map text.

    python3 tools/game_stones.py <folder> [scene folder]     writes <stone>_map.tga, <picture>_normal.tga and materials.t3d

assets/stones.json names the stones of the game: which prepared picture of assets/materials.json, a tint, and how much it shines.
A stone that is "worn" is paint on a ruin's wall: stained and streaked, and in places it has come off the stone that it names.
Its picture covers "metres" of wall, so that no stain comes back every two steps.
A scene folder comes from tools/game_scene.js: the pictures of the carvings and the furniture.
The game draws only materials whose shaders came with it. So every stone is a variant of one that it always has in memory.
The editor has no command that makes a material, so they live inside one actor that nobody sees.
"""
import base64
import io
import json
import math
import random
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PACKAGE = "castle_art_p"
BRIGHT = 4.0         # how much lighter the stone is than in the preview, whose lamps are stronger
HOLDER = 900         # number of the actor that holds the materials
PARENT = "EngineDebugMaterials.VertexPaint_2Tex_Color"
SHINE, POWER = 0.35, 18
SMOKED = 0.6         # how much of its light worn paint has kept under the smoke of the fires
GRIMY = 0.6          # and the stone behind it, which is in the wall's own shadow
BARE = 0.11          # the part of a worn wall where the paint has come off


def paint(k):
    """For each brightness in a picture: the one that gives k times the light."""
    return [min(255, round(255 * (k * (c / 255) ** 2.2) ** (1 / 2.2))) for c in range(256)]


LINEAR = [round(255 * ((c / 255) ** (1 / 2.2))) for c in range(256)]      # the game takes every picture for a photo, so bumps have to look like one


def bumps(picture):
    from PIL import Image, ImageChops
    r, g, b = picture.split()
    return Image.merge("RGB", (r, ImageChops.invert(g), b)).point(LINEAR * 3)       # y points down here


def cloud(side, across, down, seed):
    """Soft blobs, `across` by `down` of them, that go on over the edges of the picture: light from 0 to 255."""
    from PIL import Image
    dice, across, down = random.Random(seed), min(across, side), min(down, side)
    few = Image.new("F", (across, down))
    few.putdata([dice.random() * 255 for _ in range(across * down)])
    more = Image.new("F", (across + 4, down + 4))       # two more on every side: those of the far side
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):
            more.paste(few, (2 + i * across, 2 + j * down))
    w, h = side // across, side // down
    return more.resize(((across + 4) * w, (down + 4) * h), Image.BICUBIC).crop((2 * w, 2 * h, 2 * w + side, 2 * h + side))


def mixed(*parts):
    """Clouds on top of each other: (share, cloud), ..."""
    from PIL import ImageMath
    out, total = None, sum(share for share, _ in parts)
    for share, part in parts:
        out = ImageMath.lambda_eval(lambda _: _["a"] + _["b"] * (share / total), a=out or part.point(lambda v: v * 0), b=part)
    return out


def ramp(picture, low, high):
    """A mask from a cloud: black up to `low`, white from `high`."""
    k = 255 / (high - low)
    return picture.point(lambda v: v * k + -low * k).convert("L")


def _flaking(side):
    """the cloud that says where paint comes off first, and above which light it is off: big patches with ragged edges"""
    grain = mixed((0.5, cloud(side, 2, 2, 11)), (0.3, cloud(side, 8, 8, 12)), (0.14, cloud(side, 32, 32, 13)), (0.06, cloud(side, 128, 128, 14)))
    counts, level, above = grain.convert("L").histogram(), 255, 0
    while above < BARE * side * side:
        above, level = above + counts[level], level - 1
    return grain, level + 0.5


def bare(side):
    """Where a worn wall has lost its paint: white on black. The same for every stone, they share their bumps."""
    grain, level = _flaking(side)
    return ramp(grain, level, level + 1)


def repeated(picture, times, side):
    """The picture `times` across and down, `side` wide."""
    from PIL import Image
    w, h = picture.size
    out = Image.new(picture.mode, (w * times, h * times))
    for i in range(times):
        for j in range(times):
            out.paste(picture, (i * w, j * h))
    return out if out.size == (side, side) else out.resize((side, side), Image.LANCZOS)


def worn(paint_scan, light, behind_scan, behind_light, side):
    """The colour of a worn wall, `side` wide: the paint with `light` times its own, and the stone behind it."""
    from PIL import Image, ImageMath
    plain = repeated(paint_scan, 4, side)
    toned = lambda k: plain.point([v for t in light for v in paint(t * SMOKED * k)])
    # pale and dull in large stains
    stains = mixed((0.4, cloud(side, 2, 2, 21)), (0.3, cloud(side, 4, 4, 22)), (0.2, cloud(side, 16, 16, 23)), (0.1, cloud(side, 64, 64, 24)))
    wall = Image.composite(toned(1.12), toned(0.66), ramp(stains, 100, 155))
    # dark where water has run down it
    runs = ImageMath.lambda_eval(lambda _: _["a"] * _["b"] / 255, a=mixed((0.5, cloud(side, 16, 1, 31)), (0.5, cloud(side, 64, 2, 34))),
                                 b=mixed((0.7, cloud(side, 4, 2, 32)), (0.3, cloud(side, 16, 8, 33))))
    wall = Image.composite(wall.point(paint(0.5) * 3), wall, ramp(runs, 0.28 * 255, 0.6 * 255))
    # a pale rim where it broke, and behind it the stone, in the shadow of the paint near the rim
    grain, level = _flaking(side)
    wall = Image.composite(wall.point(paint(1.22) * 3), wall, ramp(grain, level - 4, level))
    stone = repeated(behind_scan, 3, side).point(paint(behind_light * GRIMY) * 3)
    stone = Image.composite(stone, stone.point(paint(0.45) * 3), ramp(grain, level, level + 6))
    return Image.composite(stone, wall, bare(side))


def scene(source, folder):
    """Write the pictures of a scene, and return their stones. Those of small things are small."""
    from PIL import Image, ImageChops, ImageStat
    listed, stones = json.loads((source / "scene.json").read_text()), {}
    reach = {}
    for model in listed["models"]:
        reach[model["stone"]] = max(reach.get(model["stone"], 0), model.get("reach") or 99)

    def load(name, side):
        """the picture with sides that are powers of two, the nearest ones, and none above `side`"""
        picture = Image.open(source / f"{name}.png").convert("RGB")
        size = tuple(min(side, 2 ** round(math.log2(length))) for length in picture.size)
        return picture if size == picture.size else picture.resize(size, Image.LANCZOS)

    def small(picture):
        return picture.convert("RGB").resize((32, 32), Image.BOX)

    # bumps that are already there: those of the stones
    there = {p.name[:-len("_normal.tga")]: small(Image.open(p)) for p in sorted(folder.glob("*_normal.tga")) if not p.name.startswith("p_")}

    def same(picture):
        """the stone whose bumps look like these, if there is one"""
        for stone, other in there.items():
            if sum(ImageStat.Stat(ImageChops.difference(small(picture), other)).mean) / 3 < 0.5:
                return stone

    for name, look in listed["pictures"].items():
        side = 256 if reach.get(name, 99) < 1 else 1024
        load(name, side).point(paint(look["bright"] * (1 if look["glow"] else BRIGHT)) * 3).save(folder / f"{name}_map.tga")
        shared = None
        if look["bumps"]:
            made = bumps(load(f"{name}_bumps", side))
            shared = same(made)
            if not shared:
                made.save(folder / f"{name}_normal.tga")
        stones[name] = {"glow": float(look["glow"])} if look["glow"] else {"picture": shared or name} if look["bumps"] else {"plain": True}
    return stones


def pictures(folder, stones, side=1024):
    """Write the colour of each stone, and the bumps of each picture it's made of."""
    from PIL import Image
    sys.path.insert(0, str(ROOT / "tools"))
    import prep_models
    recipes = json.loads((ROOT / "assets/materials.json").read_text())

    def scan(name):
        made, files = prep_models.material(name, dict(recipes[name], side=side))
        return name, dict({use: Image.open(io.BytesIO(base64.b64decode(files[f"{name}/{use}"]))).convert("RGB") for use in ("map", "normal")}, gain=made["gain"])

    def one(stone):
        look = stones[stone]
        take, light = scans[look["picture"]], [t * scans[look["picture"]]["gain"] * BRIGHT for t in look.get("tint", [1, 1, 1])]
        if look.get("worn"):
            behind = scans[look["worn"]]
            worn(take["map"], light, behind["map"], behind["gain"] * BRIGHT, 2 * side).save(folder / f"{stone}_map.tga")
        else:
            take["map"].point([v for t in light for v in paint(t)]).save(folder / f"{stone}_map.tga")

    Image.new("RGB", (8, 8)).save(folder / "black_map.tga")
    old = {(look["picture"], look["worn"]) for look in stones.values() if look.get("worn")}
    if len(old) > 1:
        raise ValueError(f"worn stones share their bumps, so they need the same pictures: {sorted(old)}")
    with ThreadPoolExecutor(6) as pool:
        scans = dict(pool.map(scan, sorted({s["picture"] for s in stones.values()} | {s["worn"] for s in stones.values() if s.get("worn")})))
        list(pool.map(one, stones))
    for name in sorted({s["picture"] for s in stones.values()}):
        bumps(scans[name]["normal"]).save(folder / f"{name}_normal.tga")
    for front, behind in old:
        bumps(Image.composite(repeated(scans[behind]["normal"], 3, 2 * side), repeated(scans[front]["normal"], 4, 2 * side), bare(2 * side))).save(folder / "worn_normal.tga")


def materials(stones):
    """A map text with one actor that holds a material M_<stone> for every stone."""
    home = "BCMPGame.Default__NoClimbStaticMeshActor_K"      # the packer merges ordinary models and throws their actors away
    out = [f"Begin Map Name={PACKAGE}", "   Begin Level NAME=PersistentLevel",
           f"      Begin Actor Class=NoClimbStaticMeshActor_K Name=NoClimbStaticMeshActor_K_{HOLDER} Archetype=NoClimbStaticMeshActor_K'{home}'"]
    for stone, look in stones.items():
        kind, colour, glow = "MaterialInstanceConstant", f"{stone}_map", look.get("glow", 0)
        if glow:       # the sky takes no light, it only glows
            slots, shine = [("Emissive", colour), *((slot, "black_map") for slot in ("Diffuse", "Diffuse2", "Spec"))], 0
        else:
            slots, shine = [("Diffuse", colour), ("Diffuse2", colour), ("Spec", colour)], look.get("shine", SHINE)
            if not look.get("plain"):
                slots += [(slot, "worn_normal" if look.get("worn") else f"{look['picture']}_normal") for slot in ("Normal", "Normal2")]
        out += [f"         Begin Object Class={kind} Name=M_{stone} ObjName=M_{stone} Archetype={kind}'Engine.Default__{kind}'",
                f"            Parent=Material'{PARENT}'"]
        for i, (slot, picture) in enumerate(slots):
            out.append(f"            TextureParameterValues({i})=(ParameterName=\"{slot}\",ParameterValue=Texture2D'{PACKAGE}.{picture}')")
        for i, (number, value) in enumerate([("EmissiveMultiply", glow), ("SpecularMultValue", shine), ("SpecPower", look.get("power", POWER))]):
            out.append(f"            ScalarParameterValues({i})=(ParameterName=\"{number}\",ParameterValue={value:.6f})")
        out += [f'            Name="M_{stone}"', "         End Object"]
    part = f"StaticMeshComponent_{HOLDER}"
    out += [f"         Begin Object Class=StaticMeshComponent Name=StaticMeshComponent0 ObjName={part} Archetype=StaticMeshComponent'{home}:StaticMeshComponent0'",
            *(f"            Materials({i})=MaterialInstanceConstant'M_{stone}'" for i, stone in enumerate(stones)),
            f'            Name="{part}"', "         End Object",
            f"         StaticMeshComponent=StaticMeshComponent'{part}'", f"         Components(0)=StaticMeshComponent'{part}'",
            "         Location=(X=0.000000,Y=0.000000,Z=-9000.000000)", "      End Actor", "   End Level", "End Map"]
    return "\n".join(out) + "\n"


SKY = {f"sky_{q}": {"glow": 1.0} for q in range(4)}             # its pictures come from game_sky.js
PLAN = {name: {"glow": 1.0} for name in ("plan", "planm")}      # the small map and its mirror image, from game_plan.js


def held(stones, more):
    """All that gets a material: the stones, what other tools draw, and the pictures of carvings and furniture."""
    return {**stones, **SKY, **PLAN, **more}


def main(argv):
    folder = Path(argv[1])
    folder.mkdir(parents=True, exist_ok=True)
    stones = json.loads((ROOT / "assets/stones.json").read_text())
    pictures(folder, stones)
    more = scene(Path(argv[2]), folder) if len(argv) > 2 else {}
    (folder / "materials.t3d").write_text(materials(held(stones, more)))
    print(f"{len(stones)} stones, {len(more)} for carvings and furniture")


if __name__ == "__main__":
    main(sys.argv)
