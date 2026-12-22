#!/usr/bin/env python3
"""Make the downloaded models and materials ready for the castle: fewer triangles, smaller
pictures, colours that suit the place.

    python3 tools/get_models.py      (once, to download them)
    python3 tools/prep_models.py     -> preview/models.js, which the preview page loads

assets/models.json says what becomes of each model, assets/materials.json the same for the
scans of stone, brick and wood: how many metres one picture covers (metres), how much of its
colour stays (sat), and its mean colour in the castle as linear light (tone). The result is left out of git: it is
large, and this makes it again. Models that haven't changed are taken from assets/ready/.
"""
import base64
import hashlib
import io
import random
import json
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
FROM = ROOT / "assets" / "polyhaven"
READY = ROOT / "assets" / "ready"
OUT = ROOT / "preview" / "models.js"
OWN = [ROOT / "preview/src/models_dead.js", ROOT / "preview/src/models_things.js"]
SIDE = {"map": 512, "normal": 512, "arm": 256}


def mesh(name, recipe):
    """One model as prep_model.js makes it, kept until the recipe or the tools change.

    Without a recipe it is one of our own, from preview/src/models_*.js.
    """
    tools = [ROOT / "tools/prep_model.js", ROOT / "tools/simplify.js"] + ([] if recipe else OWN)
    made_of = json.dumps(recipe, sort_keys=True).encode() + b"".join(tool.read_bytes() for tool in tools)
    place = READY / f"{name}-{hashlib.sha256(made_of).hexdigest()[:12]}.json"
    if not place.is_file():
        what = [json.dumps(recipe), str(FROM)] if recipe else ["own", name]
        done = subprocess.run(["node", str(ROOT / "tools/prep_model.js"), *what],
                              capture_output=True, text=True)
        if done.returncode:
            raise RuntimeError(f"{name}: {done.stderr.strip()[-300:]}")
        READY.mkdir(parents=True, exist_ok=True)
        for old in READY.glob(f"{name}-*.json"):
            old.unlink()
        place.write_text(done.stdout)
    return dict(json.loads(place.read_text()), **{"from": recipe["from"] if recipe else None})


def jpeg(image, quality=84, **more):
    out = io.BytesIO()
    image.save(out, "JPEG", quality=quality, **more)
    return base64.b64encode(out.getvalue()).decode()


def picture(model, name, side=512):
    """A picture of a model, made smaller, as base64."""
    image = Image.open(FROM / model / name).convert("RGB")
    image.thumbnail((side, side), Image.LANCZOS)
    return jpeg(image)


def mean(image):
    """The mean colour as linear light."""
    raw = image.resize((64, 64), Image.BOX).tobytes()
    return [sum((v / 255) ** 2.2 for v in raw[k::3]) / (len(raw) // 3) for k in range(3)]


def bright(colour):
    return 0.3 * colour[0] + 0.6 * colour[1] + 0.1 * colour[2]


def tone(image, sat, want):
    """Give the picture the wanted hue. Returns it as bright as it was, and the gain that makes it as dark as wanted."""
    grey = [0.3 * (1 - sat), 0.6 * (1 - sat), 0.1 * (1 - sat)]
    image = image.convert("RGB", [grey[0] + sat, grey[1], grey[2], 0, grey[0], grey[1] + sat, grey[2], 0,
                                  grey[0], grey[1], grey[2] + sat, 0])
    now = mean(image)
    scale = [(w / bright(want) * bright(now) / n) ** (1 / 2.2) for w, n in zip(want, now)]
    image = image.point([min(255, round(v * s)) for s in scale for v in range(256)])
    return image, round(bright(want) / bright(mean(image)), 4)


def courses(side, rows):
    """Squared blocks in level rows as (x0, y0, x1, y1). A block may run over the right edge and go on at the left."""
    rng, out, last, first = random.Random(5), [], [], []
    edges = [round(i * side / rows) for i in range(rows + 1)]
    for y0, y1 in zip(edges, edges[1:]):
        for _ in range(1000):
            n = rng.choice((3, 4, 4, 5)) if rows > 4 else 3
            cuts = sorted(rng.randrange(side) for _ in range(n))
            gaps = [(b - a) % side for a, b in zip(cuts, cuts[1:] + cuts[:1])]
            joints = last + (first if y1 == side else [])
            if min(gaps) > side * 0.13 and not [1 for a in cuts for b in joints if min(abs(a - b), side - abs(a - b)) < side * 0.03]:
                break
        if not out:
            first = cuts
        out += [(a, y0, a + g, y1) for a, g in zip(cuts, gaps)]
        last = cuts
    return out


def ashlar(stone, side, rows):
    """A wall of squared blocks with thin joints. Every block is cut from its own place in the scan of a stone."""
    rng, out = random.Random(11), {}
    blocks, joint = courses(side, rows), max(1, side // 340)
    looks = [(rng.random(), rng.random(), rng.uniform(0.86, 1.1), rng.random() < 0.5) for _ in blocks]
    rough = [rng.uniform(-1, 1) for _ in range(997)]
    edge = Image.new("L", (side, side), 0)                      # how near the joint: 255 in it, 0 on the face
    pen = ImageDraw.Draw(edge)
    tilt = {k: Image.new("L", (side, side), 0) for k in "lrtb"}
    wide = joint * 5
    for x0, y0, x1, y1 in blocks:
        for dx in (0, -side):
            a, b = x0 + dx, x1 + dx
            for x in (a, b):                                     # cut by hand, so not quite straight
                worn = [(x + rough[(x0 + y) % len(rough)] * joint, y) for y in range(y0, y1 + joint, joint * 4)]
                pen.line(worn, fill=255, width=joint * 2)
            for x, y in ((a, y0), (b, y0), (a, y1), (b, y1)):    # and the corners are knocked off
                r = joint * (2 + 1.5 * rough[(x0 + y) % len(rough)])
                pen.ellipse([x - r, y - r, x + r, y + r], fill=255)
            for key, box in (("l", [a, y0, a + wide, y1]), ("r", [b - wide, y0, b, y1]), ("t", [a, y0, b, y0 + wide]), ("b", [a, y1 - wide, b, y1])):
                ImageDraw.Draw(tilt[key]).rectangle(box, fill=150)
        for y in (y0, y1):
            n = side // (joint * 4)
            pen.line([(i * side / n, y + rough[(i % n + y % side) % len(rough)] * joint) for i in range(n + 1)], fill=255, width=joint * 2)

    def soft(image, r):                                          # a blur that goes on over the edges
        big = Image.new(image.mode, (side * 3, side * 3))
        for i in range(9):
            big.paste(image, (i % 3 * side, i // 3 * side))
        return big.filter(ImageFilter.GaussianBlur(r)).crop((side, side, 2 * side, 2 * side))

    near, far = soft(edge, joint * 0.8), soft(edge, joint * 5)
    for use, scan in stone.items():
        w, h = scan.size
        double = Image.new("RGB", (w * 2, h * 2))
        for i in range(4):
            double.paste(scan, (i % 2 * w, i // 2 * h))
        wall = Image.new("RGB", (side, side))
        for (x0, y0, x1, y1), (u, v, light, _) in zip(blocks, looks):
            size = (x1 - x0, y1 - y0)
            cut = double.crop((int(u * w), int(v * h), int(u * w) + min(w, size[0]), int(v * h) + min(h, size[1]))).resize(size, Image.LANCZOS)
            if use == "map":
                cut = cut.point([min(255, round(c * light)) for c in range(256)] * 3)
            wall.paste(cut, (x0, y0))
            wall.paste(cut, (x0 - side, y0))
        if use == "map":
            wall = Image.composite(wall.point([round(c * 0.5) for c in range(256)] * 3), wall, near)
        elif use == "normal":
            for key, colour in (("l", (70, 128, 205)), ("r", (186, 128, 205)), ("t", (128, 186, 205)), ("b", (128, 70, 205))):
                wall = Image.composite(Image.new("RGB", (side, side), colour), wall, soft(tilt[key], joint * 1.5))
        else:
            ao, rough, rest = wall.split()
            ao = ImageChops.multiply(ao, far.point([255 - round(c * 0.6) for c in range(256)]))
            ao = ImageChops.multiply(ao, near.point([255 - round(c * 0.55) for c in range(256)]))
            wall = Image.merge("RGB", (ao, rough, rest))
        out[use] = wall
    return out


def material(name, recipe):
    """One scan as the page gets it, with its three pictures: colour, bumps, and shade + roughness."""
    side, box = recipe.get("side", 2048), recipe.get("crop", [0, 0, 1, 1])

    def take(use, side):
        image = Image.open(FROM / recipe["from"] / f"{use}.jpg").convert("RGB")
        w, h = image.size
        return image.crop((round(box[0] * w), round(box[1] * h), round(box[2] * w), round(box[3] * h))).resize((side, side), Image.LANCZOS)

    scan = {use: take(use, side) for use in ("map", "normal", "arm")}
    if "rows" in recipe:
        scan = ashlar(scan, side, recipe["rows"])
    colour, gain = tone(scan["map"], recipe["sat"], recipe["tone"])
    pictures = {f"{name}/map": jpeg(colour, 86), f"{name}/normal": jpeg(scan["normal"], 86, subsampling=0),
                f"{name}/arm": jpeg(scan["arm"].resize((side // 2, side // 2), Image.LANCZOS))}
    return {"metres": recipe["metres"], "angle": recipe.get("angle", 0), "gain": gain, "tone": recipe["tone"]}, pictures


def script(models, materials, pictures, shrink):
    """The text of models.js; every picture is in it once, however many models use it."""
    pictures = dict(pictures)
    for made in models.values():
        for group in made["groups"]:
            look = dict(group["look"])
            for use, name in look.items():
                if name:
                    key = look[use] = f"{made['from']}/{name}"
                    if key not in pictures:
                        pictures[key] = shrink(made["from"], name)
            group["look"] = look
    return "window.CASTLE_MODELS = " + json.dumps({"models": models, "materials": materials, "pictures": pictures}, separators=(",", ":")) + ";\n"


def main():
    recipes = json.loads((ROOT / "assets/models.json").read_text())
    if not FROM.is_dir():
        print("prep_models: run tools/get_models.py first", file=sys.stderr)
        return 1
    own = json.loads(subprocess.run(["node", str(ROOT / "tools/prep_model.js"), "own"],
                                    capture_output=True, text=True, check=True).stdout)
    twice = sorted(set(own) & set(recipes))
    if twice:
        print(f"prep_models: two models with one name: {', '.join(twice)}", file=sys.stderr)
        return 1
    recipes.update(dict.fromkeys(own))
    with ThreadPoolExecutor(8) as pool:
        models = dict(zip(recipes, pool.map(mesh, recipes, recipes.values())))
        scans = json.loads((ROOT / "assets/materials.json").read_text())
        ready = dict(zip(scans, pool.map(material, scans, scans.values())))
    materials = {name: made for name, (made, _) in ready.items()}
    scanned = {key: text for _, part in ready.values() for key, text in part.items()}
    sides = {}
    for made in models.values():
        for group in made["groups"]:
            for use, name in group["look"].items():
                if name:
                    sides[(made["from"], name)] = SIDE[use]
    OUT.write_text(script(models, materials, scanned, lambda model, name: picture(model, name, sides[(model, name)])))
    print(f"{len(models)} models and {len(materials)} materials, {sum(m['triangles'] for m in models.values())} triangles, "
          f"{OUT.stat().st_size / 1e6:.1f} MB in {OUT.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
