#!/usr/bin/env python3
"""How hard is it for a bot to find its way? The game's route finder looks at 1024 borders between pieces of walking mesh
and then gives up (Engine/Classes/NavMeshPathGoalEvaluator.uc, MaxPathVisits), and it looks in the straight direction of
the target first. So a way that starts by leading away from the target, such as one out of a cellar, is found late or never.

    python3 dev/nav/routes.py [map.upk] [loaded layout.json]      (default: build/slim.upk build/loaded.json)

Walks from the middle of every ground-level and lower place to the middle of every other one, as the route finder does, and
prints how many borders it looks at. Over 1024 a bot doesn't find the way.
"""
import collections
import heapq
import json
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from walkmap import ROOT, UNITS, UP, Walk, _inside  # noqa: E402

LIMIT = 1024
WIDE = 60.0          # units: a border narrower than a body is no way through
APART, STEP = 20.0, 45.0


def borders(polys):
    """{piece: [(other piece, middle of the border)]}"""
    grid, segs = collections.defaultdict(list), []
    for k, p in enumerate(polys):
        pts = p["pts"]
        for a, b in zip(pts, pts[1:] + pts[:1]):
            if math.dist(a[:2], b[:2]) < WIDE:
                continue
            s = len(segs); segs.append((k, a, b))
            for i in range(int(min(a[0], b[0]) - APART) // 256, int(max(a[0], b[0]) + APART) // 256 + 1):
                for j in range(int(min(a[1], b[1]) - APART) // 256, int(max(a[1], b[1]) + APART) // 256 + 1):
                    grid[i, j].append(s)
    ways, seen = collections.defaultdict(list), set()
    for cell in grid.values():
        for n, s in enumerate(cell):
            k, a, b = segs[s]
            ux, uy, l = b[0] - a[0], b[1] - a[1], math.dist(a[:2], b[:2])
            ux, uy = ux / l, uy / l
            for t in cell[n + 1:]:
                k2, c, d = segs[t]
                if k2 == k or (s, t) in seen:
                    continue
                if any(abs((q[0] - a[0]) * uy - (q[1] - a[1]) * ux) > APART for q in (c, d)):
                    continue
                along = sorted((q[0] - a[0]) * ux + (q[1] - a[1]) * uy for q in (c, d))
                lo, hi = max(0, along[0]), min(l, along[1])
                if hi - lo < WIDE:
                    continue
                m = (lo + hi) / 2
                z1 = a[2] + (b[2] - a[2]) * m / l
                cm = ((a[0] + ux * m - c[0]) * (d[0] - c[0]) + (a[1] + uy * m - c[1]) * (d[1] - c[1])) / max(1e-9, (d[0] - c[0]) ** 2 + (d[1] - c[1]) ** 2)
                if abs(z1 - (c[2] + (d[2] - c[2]) * cm)) > STEP:
                    continue
                seen.add((s, t))
                at = (a[0] + ux * m, a[1] + uy * m, z1)
                ways[k].append((k2, at)); ways[k2].append((k, at))
    return ways


def find(polys, ways, here, there, goal, limit=10 ** 9):
    """(borders looked at, length of the way in metres or None)"""
    start = here[1]
    best, todo, done, count = {}, [(math.dist(start, goal), 0.0, here[0], start, None)], set(), 0
    while todo:
        _, so_far, k, at, key = heapq.heappop(todo)
        if key in done:
            continue
        done.add(key); count += 1
        if k == there:
            return count, (so_far + math.dist(at, goal)) / UNITS
        if count >= limit:
            return count, None
        for k2, m in ways[k]:
            key2, cost = (min(k, k2), max(k, k2), m), so_far + math.dist(at, m)
            if key2 not in done and cost < best.get(key2, math.inf):
                best[key2] = cost
                heapq.heappush(todo, (cost + math.dist(m, goal), cost, k2, m, key2))
    return count, None


def piece(walk, x, y, z, near=90):
    """the piece of walking mesh at a spot in metres, and the spot in game units; the nearest one within 3 m"""
    X, Y, Z = x * UNITS, -y * UNITS, z * UNITS + UP
    for r in (0, 64, 128, 192):
        for dx, dy in ((0, 0), (r, 0), (-r, 0), (0, r), (0, -r), (r, r), (-r, -r), (r, -r), (-r, r)):
            for p in walk.grid[int(X + dx) // 256, int(Y + dy) // 256]:
                if _inside(p["pts"], X + dx, Y + dy) and abs(sum(q[2] for q in p["pts"]) / len(p["pts"]) - Z) < near:
                    return walk.index[id(p)], (X + dx, Y + dy, Z)
    return None


def main(argv):
    walk = Walk(argv[0] if argv else ROOT / "build/slim.upk")
    plan = json.loads(Path(argv[1] if len(argv) > 1 else ROOT / "build/loaded.json").read_text())
    walk.index = {id(p): k for k, p in enumerate(walk.polys)}
    ways = borders(walk.polys)
    print(f"{len(walk.polys)} pieces of walking mesh, {sum(map(len, ways.values())) // 2} borders")
    spots = {}
    for a in plan["areas"]:
        if a["floor"] > 12 or a["kind"] in ("hall",):
            continue
        xs, ys = [p[0] for p in a["polygon"]], [p[1] for p in a["polygon"]]
        q = piece(walk, (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, a["floor"])
        if q:
            spots[a["id"]] = (a["floor"], *q)
    pairs = collections.defaultdict(list)
    for i, (fi, ki, pi) in spots.items():
        for j, (fj, kj, pj) in spots.items():
            if i != j:
                n, way = find(walk.polys, ways, (ki, pi), kj, pj)
                pairs[fi, fj].append((n, way, i, j))
    print("from -> to floor: ways looked at, share that is over the limit of 1024, the hardest")
    for (a, b), rows in sorted(pairs.items()):
        rows.sort(key=lambda r: -r[0])
        none = sum(r[1] is None for r in rows)
        n = sum(r[0] > LIMIT and r[1] is not None for r in rows)
        print(f"{a:4g} -> {b:<4g} {len(rows):4} ways, over the limit {100 * n / len(rows):3.0f} %, no way at all {none:3}; "
              f"half need {rows[len(rows) // 2][0]}, worst {rows[0][2]} -> {rows[0][3]} {rows[0][0]}")
    return spots, walk, ways


if __name__ == "__main__":
    main(sys.argv[1:])
