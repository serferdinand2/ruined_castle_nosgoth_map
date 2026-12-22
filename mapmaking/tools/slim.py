#!/usr/bin/env python3
"""Make a packed map smaller without changing what the game shows: slim.py <in.upk> <out.upk> [start of a name]...

A model carries, for each triangle, 12 numbers that name its neighbours. Only materials that split triangles
while drawing (tessellation) read them; ours don't, and the packer leaves the list out for consoles too.
It is over a third of a model. Bytes that no object owns any more (bodies that world.py replaced) go as well.

Models whose names start as given lose their tree for hits too (a sixth of a model). That is for models nothing
can hit, because their actors don't collide; the packer does the same for consoles to models marked for it.
"""
import struct
import sys
from bisect import bisect_left
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import mapfile  # noqa: E402

NO_LINES = struct.pack("<3i", 2, 0, 2)       # an empty list of lines to draw the model as wire, then a list of 2-byte numbers


def neighbours(body):
    """[(from, to)] the lists of neighbours in a model's body, without their counts"""
    found, pos = [], body.find(NO_LINES)
    while pos >= 0:
        count, = struct.unpack_from("<i", body, pos + 12) if pos + 16 <= len(body) else (0,)
        corners_at = pos - 8 - count // 2          # the list of corners stands before it, a quarter as long
        if (count > 0 and count % 12 == 0 and pos + 16 + 2 * count <= len(body) and corners_at >= 0
                and struct.unpack_from("<2i", body, corners_at) == (2, count // 4)):
            found.append((pos + 16, pos + 16 + 2 * count))
        pos = body.find(NO_LINES, pos + 1)
    return found


def tree(body, triangles):
    """[(from, to)] the two lists of a model's tree for hits, without their counts: branches of 6 bytes, then a leaf of 8 for each triangle"""
    leaves = body.find(struct.pack("<2i", 8, triangles))
    while leaves >= 0:
        for branches in range(1, (leaves - 8) // 6 + 1):
            at = leaves - 8 - 6 * branches
            if struct.unpack_from("<2i", body, at) == (6, branches) and leaves + 8 + 8 * triangles <= len(body):
                return [(at + 8, leaves), (leaves + 8, leaves + 8 + 8 * triangles)]
        leaves = body.find(struct.pack("<2i", 8, triangles), leaves + 1)
    return []


def slim(data, hollow=()):
    """hollow: how the names begin of models that nothing can hit; they lose their trees too"""
    m = mapfile.MapFile(data)
    if m.guids_at > m.start:
        raise SystemExit("slim: the map has a table behind its objects")
    said = sorted(mapfile.places(data, m.start))         # numbers that say where in the file they are
    out, last = bytearray(data[:m.start]), m.start
    order = sorted(range(len(m.package.places)), key=lambda i: m.package.places[i][0])
    for i in order:
        at, size, entry = m.package.places[i]
        if at < last:
            raise SystemExit("slim: two objects share bytes")
        last = at + size
        body, cuts = bytearray(data[at:at + size]), []
        cls, name = m.package.exports[i]
        if cls == "StaticMesh":
            cuts = neighbours(body)
            if len(cuts) == 1 and name.split(".")[-1].lower().startswith(tuple(h.lower() for h in hollow)) and hollow:
                cuts = tree(body, (cuts[0][1] - cuts[0][0]) // 24) + cuts
        own = []
        for k in said[bisect_left(said, at + 12):bisect_left(said, at + size)]:
            fits = struct.unpack_from("<I", data, k - 4)[0] <= at + size - k - 4       # the size before it: its data lies in this body
            if fits and not any(a <= k - at < b for a, b in cuts):
                own.append(k - at - sum(b - a for a, b in cuts if b <= k - at))
        for a, b in reversed(cuts):
            struct.pack_into("<i", body, a - 4, 0)
            del body[a:b]
        for k in own:
            struct.pack_into("<I", body, k, len(out) + k + 4)
        struct.pack_into("<2I", out, entry + 32, len(body), len(out))
        out += body
    return bytes(out)


def main(argv):
    data = Path(argv[0]).read_bytes()
    out = slim(data, tuple(argv[2:]))
    Path(argv[1]).write_bytes(out)
    print(f"the map is {(len(data) - len(out)) / 1e6:.1f} MB smaller: {len(out) / 1e6:.1f} MB")


if __name__ == "__main__":
    main(sys.argv[1:])
