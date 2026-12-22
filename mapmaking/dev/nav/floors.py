#!/usr/bin/env python3
"""How much of every floor has walking mesh. Bots walk only there, and vampires start a climb only from there.

    python3 dev/nav/floors.py [map.upk] [loaded layout.json]      (default: build/slim.upk build/loaded.json)

Prints every floor that is covered less than 85 %, the worst first. After a good build none is below 60 %.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from walkmap import ROOT, Walk  # noqa: E402
import layout  # noqa: E402


def share(walk, area, z):
    px, py = zip(*area["polygon"]); n = hit = 0
    x = min(px) + 1
    while x < max(px) - 0.99:
        y = min(py) + 1
        while y < max(py) - 0.99:
            if layout.inside(area["polygon"], [x, y]):
                n += 1; hit += walk.at(x, y, z)
            y += 1
        x += 1
    return n, hit


if __name__ == "__main__":
    walk = Walk(sys.argv[1] if len(sys.argv) > 1 else ROOT / "build/slim.upk")
    data = json.loads(Path(sys.argv[2] if len(sys.argv) > 2 else ROOT / "build/loaded.json").read_text())
    rows = [(hit / n, n, a["id"], a["kind"], a["floor"]) for a in data["areas"] for n, hit in [share(walk, a, a["floor"])] if n]
    bare = sum(n - round(s * n) for s, n, *_ in rows)
    print(f"{len(walk.polys)} walking polygons; {len(rows)} floors: {sum(s > 0.8 for s, *_ in rows)} covered over 80 %, "
          f"{sum(0.05 < s <= 0.8 for s, *_ in rows)} partly, {sum(s <= 0.05 for s, *_ in rows)} bare; {bare} of {sum(n for _, n, *_ in rows)} m2 without mesh")
    for s, n, name, kind, floor in sorted(rows):
        if s < 0.85:
            print("  %3d%% of %4d m2  %s (%s, floor at %s m)" % (s * 100, n, name, kind, floor))
