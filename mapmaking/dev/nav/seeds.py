#!/usr/bin/env python3
"""Did the walking map grow from every seed of tools/walks.py? And what did the editor say?

    python3 dev/nav/seeds.py [map.upk] [layout.json]      (default: build/slim.upk layout/castle.json)

The editor's own count is the line "Couldn't find ground position for seed" in build/geo/paths/editor.txt:
18 of 710 in the build of 2026-12-19 with seeds 20 units over the floor, 304 with seeds at 110.
"""
import collections
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from walkmap import ROOT, Walk  # noqa: E402
import layout  # noqa: E402
import walks  # noqa: E402

if __name__ == "__main__":
    walk = Walk(sys.argv[1] if len(sys.argv) > 1 else ROOT / "build/slim.upk")
    data = layout.load(sys.argv[2] if len(sys.argv) > 2 else ROOT / "layout/castle.json")
    by, total, good = collections.defaultdict(lambda: [0, 0]), 0, 0
    for part in walks.walks(data):
        for s in part["seeds"]:
            ok = walk.at(*s["pos"]); total += 1; good += ok
            by[s["area"]][0] += ok; by[s["area"]][1] += 1
    print(f"{total} seeds; {good} have walking mesh under them")
    for area, (ok, n) in sorted(by.items(), key=lambda kv: kv[1][0] / kv[1][1]):
        if ok < n:
            print(f"  {area}: {ok} of {n}")
    log = ROOT / "build/geo/paths/editor.txt"
    if log.exists():
        print("the editor could not place", log.read_text(errors="replace").count("Couldn't find ground position for seed"), "seeds in its last walking-map build")
