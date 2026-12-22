#!/usr/bin/env python3
"""Which climb panels start from walking mesh: the others are never climbed, however good they are.

    python3 dev/nav/panels.py [map.upk] [climb.json]      (default: build/slim.upk build/scene/climb.json)

Also writes build/panels.json: every panel with "mesh" (the share of its foot that has walking mesh) and the spot to
stand at for a try in the game (dev/game/climb.sh <name> <X> <Y> <Z> <yaw> <seconds>).
"""
import collections
import json
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from walkmap import ROOT, UNITS, UP, Walk  # noqa: E402


def covered(walk, p):
    n = max(1, int((abs(p["b"][0] - p["a"][0]) + abs(p["b"][1] - p["a"][1])) / 0.5)); hit = 0
    for k in range(n):
        t = (k + 0.5) / n; mx = p["a"][0] + (p["b"][0] - p["a"][0]) * t; my = p["a"][1] + (p["b"][1] - p["a"][1]) * t
        hit += any(walk.at(mx + p["out"][0] * d, my + p["out"][1] * d, p["foot"]) for d in (0.5, 0.9))
    return hit / n


if __name__ == "__main__":
    walk = Walk(sys.argv[1] if len(sys.argv) > 1 else ROOT / "build/slim.upk")
    panels = json.loads(Path(sys.argv[2] if len(sys.argv) > 2 else ROOT / "build/scene/climb.json").read_text())
    have, lack, out = collections.Counter(), collections.Counter(), []
    for p in panels:
        c = covered(walk, p); key = "from the ground" if abs(p["foot"]) < 0.5 else "from below ground" if p["foot"] < 0 else "from up to 7 m" if p["foot"] <= 7 else "from higher"
        (have if c >= 0.5 else lack)[key] += 1
        mx, my = (p["a"][0] + p["b"][0]) / 2, (p["a"][1] + p["b"][1]) / 2
        out.append(dict(p, mesh=round(c, 2), stand=[round((mx + p["out"][0] * 1.2) * UNITS), round(-(my + p["out"][1] * 1.2) * UNITS), round(p["foot"] * UNITS + UP + 90)],
                        yaw=(round(math.atan2(p["out"][1], -p["out"][0]) * 32768 / math.pi) + 65536) % 65536))
    print(f"{len(panels)} panels; start from walking mesh: {dict(have)}; without: {dict(lack)}")
    (ROOT / "build/panels.json").write_text(json.dumps(out))
