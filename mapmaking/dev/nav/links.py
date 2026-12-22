#!/usr/bin/env python3
"""Which pieces of the walking map a bot can go between, as the map itself stores it, and how wide each link is.

    python3 dev/nav/links.py [map .upk or .udk] [loaded layout.json] [room room]...
        (default: build/slim.upk build/loaded.json, and the two rooms of every staircase)

Every link stores the widest of the editor's body sizes that fits through it (the PathSizes of its scout), and a bot only
takes a link at least as wide as its body: the fighters are 28 to 42 units wide (radius). So a way between two rooms is
as wide as its narrowest link; under FIGHTER no bot takes it. Reads the cooked map and the editor's own file alike.

A walking mesh holds, behind its pieces and its outer borders, one record per link: 38 bytes for a border between two of
its own pieces (which list it among their edges), 92 for a link to a piece of another area (with both pieces named:
the area's Pylon and the piece's number), 96 for a drop. Their kinds are listed before the pieces.
"""
import collections
import heapq
import json
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools")); sys.path.insert(0, str(Path(__file__).resolve().parent))
import upk  # noqa: E402
from walkmap import _Reader  # noqa: E402

FIGHTER = 48              # udk/classes/castle_editor/CastleScout.uc: the size that fits every fighter
RECORD = {"FNavMeshEdgeBase": 38, "FNavMeshCrossPylonEdge": 92, "FNavMeshDropDownEdge": 96, "FNavMeshOneWayBackRefEdge": 92}


class Walking:
    """pieces {(Pylon ref, number): corners}, joins [(piece, piece, width)] both ways, drops [(from, to, width)]"""

    def __init__(self, pieces, joins, drops):
        self.pieces, self.joins, self.drops = pieces, joins, drops
        self.next = collections.defaultdict(dict)
        for a, b, w in joins:
            self.next[a][b] = max(w, self.next[a].get(b, 0)); self.next[b][a] = max(w, self.next[b].get(a, 0))
        for a, b, w in drops:
            self.next[a][b] = max(w, self.next[a].get(b, 0))

    def widest(self, start, goal):
        """the narrowest link on the widest way from any piece of start to any of goal; 0 when there is none"""
        best, todo = {}, [(-1e9, k) for k in start]
        while todo:
            width, k = heapq.heappop(todo); width = -width
            if k in goal:
                return width
            for n, w in self.next[k].items():
                v = min(width, w)
                if v > best.get(n, -1):
                    best[n] = v; heapq.heappush(todo, (-v, n))
        return 0


def _mesh(body, me, names):
    r = _Reader(body); r.take("iq2i"); points = []
    for _ in range(r.take("i")):
        points.append(r.take("3f")); r.words()
    count = r.take("i")
    kinds = [names[struct.unpack_from("<iHii", body, r.at + 14 * j)[2]] for j in range(count)]; r.at += 14 * count
    owners, pieces, flat = collections.defaultdict(list), {}, 0
    for n in range(r.take("i")):
        corners = r.words(); edges = r.words(); r.take("3f"); normal = r.take("3f"); r.take("6fBi"); r.take("f")
        pieces[(me, n)] = [points[q] for q in corners]; flat += abs(normal[2]) > 0.6
        for e in edges:
            owners[e].append(n)
    r.take("32f"); borders = r.take("i"); r.at += 6 * borders; r.take("6fB")
    at, joins, drops = r.at, [], []
    for j, kind in enumerate(kinds):
        if kind == "FNavMeshEdgeBase":
            if len(owners[j]) == 2:
                joins.append(((me, owners[j][0]), (me, owners[j][1]), struct.unpack_from("<f", body, at + 8)[0]))
        elif kind != "FNavMeshOneWayBackRefEdge":          # the far end's note of a one-way link: not a way back
            a = (struct.unpack_from("<i", body, at + 42)[0], struct.unpack_from("<H", body, at + 62)[0])
            b = (struct.unpack_from("<i", body, at + 66)[0], struct.unpack_from("<H", body, at + 86)[0])
            (joins if kind == "FNavMeshCrossPylonEdge" else drops).append((a, b, struct.unpack_from("<f", body, at + 12)[0]))
        at += RECORD[kind]
    if at != len(body):
        raise ValueError("the links don't fill the mesh")
    return pieces, joins, drops, flat / max(len(pieces), 1)


def read(path):
    kept = {}
    unpack = upk._unpack_chunks

    def keep(data, chunks, method):
        kept["data"] = unpack(data, chunks, method); return kept["data"]
    upk._unpack_chunks = keep
    try:
        package = upk.Package(path)
    finally:
        upk._unpack_chunks = unpack
    data = kept.get("data") or Path(path).read_bytes()
    ref = {name: i + 1 for i, (_, name) in enumerate(package.exports)}
    meshes = collections.defaultdict(list)
    for (cls, name), (at, size, _) in zip(package.exports, package.places):
        if cls == "NavigationMeshBase" and ".Pylon_" in name:
            meshes[name.rsplit(".", 1)[0]].append(data[at:at + size])
    pieces, joins, drops = {}, [], []
    for pylon, bodies in meshes.items():     # each Pylon holds its walking mesh and the mesh of its walls: the flat one
        best = None
        for body in bodies:
            try:
                got = _mesh(body, ref[pylon], package.names)
            except (ValueError, struct.error, IndexError):
                continue
            if got[0] and (best is None or got[3] > best[3]):
                best = got
        if best and best[3] > 0.6:
            pieces.update(best[0]); joins += best[1]; drops += best[2]
    return Walking(pieces, joins, drops)


def rooms(walk, plan, up=24000, scale=64):
    """the room of each piece: the area its middle stands in, at the floor nearest to it"""
    sys.path.insert(0, str(ROOT / "tools")); import layout
    out = {}
    for key, corners in walk.pieces.items():
        x, y, z = [sum(p[i] for p in corners) / len(corners) for i in range(3)]
        x, y, z = x / scale, -y / scale, (z - up) / scale
        area = min((a for a in plan["areas"] if abs(a["floor"] - z) < 1.6 and layout.inside(a["polygon"], [x, y])),
                   key=lambda a: abs(a["floor"] - z), default=None)
        out[key] = area["id"] if area else None
    return out


def main(argv):
    path = argv[1] if len(argv) > 1 else ROOT / "build" / "slim.upk"
    plan = json.loads(Path(argv[2] if len(argv) > 2 else ROOT / "build" / "loaded.json").read_text())
    walk = read(path)
    sizes = collections.Counter(round(w) for _, _, w in walk.joins)
    print(f"{len(walk.pieces)} pieces, {len(walk.joins)} links, {len(walk.drops)} drops; widths:",
          ", ".join(f"{w}: {n}" for w, n in sorted(sizes.items())))
    by = collections.defaultdict(set)
    for key, room in rooms(walk, plan).items():
        by[room].add(key)
    pairs = list(zip(argv[3::2], argv[4::2])) or [(s["from"], s["to"]) for s in plan["links"] if s["type"] == "stairs"]
    narrow = 0
    for a, b in pairs:
        w = walk.widest(by[a], by[b]); narrow += w < FIGHTER
        print(f"  {a:>18} -> {b:<18} {w:5.0f}{'   too narrow for every fighter' if w < FIGHTER else ''}")
    print(f"{narrow} of {len(pairs)} ways too narrow for bots")


if __name__ == "__main__":
    main(sys.argv)
