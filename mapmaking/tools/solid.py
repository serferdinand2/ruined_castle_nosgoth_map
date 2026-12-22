#!/usr/bin/env python3
"""Make the models in an editor map solid: solid.py <map.udk> <solid map.udk>

The engine lets people and arrows pass through a model that has no simple collision shape, unless the model
says to use its own triangles. The editor has a tick box for that and no command, so this writes the three
switches into the map. The map has to hold their names already; make_t3d.py sees to that with tags.

Pictures get NeverStream, so that the packer leaves all their sizes in the map and not in a file of its own.
"""
import struct
import sys
from pathlib import Path

import upk

SWITCHES = ("UseSimpleLineCollision", "UseSimpleBoxCollision", "UseSimpleRigidBodyCollision")
NAMES = SWITCHES + ("NeverStream",)
SET = {"StaticMesh": [(name, 0) for name in SWITCHES], "Texture2D": [("NeverStream", 1)]}


def _end_of_properties(data, names, pos, end):
    """(where the closing None stands, names of the properties before it)"""
    found = []
    while pos < end:
        name, _, kind, _, size = struct.unpack_from("<5i", data, pos)
        if names[name] == "None":
            return pos, found
        found.append(names[name])
        pos += 24 + {"StructProperty": 8, "ByteProperty": 8, "BoolProperty": 1}.get(names[kind], 0) + size
    raise ValueError("a model's properties don't end")


# Nobody gets past the rim, and the editor crashes building paths on a solid cliff. Carvings and furniture (s_) have
# boxes that people bump into; for each solid model that is placed, the packer writes its triangles into the map again.
OUT_OF_REACH = ("cliff", "sky", "s_")


def solid(data, out_of_reach=OUT_OF_REACH):
    p = upk.Package(data)
    if p.compression:
        raise SystemExit("solid: the map is compressed")
    out = bytearray(data)
    for (cls, name), (at, size, entry) in zip(p.exports, p.places):
        if cls not in SET or name.split(".")[-1].startswith(out_of_reach):
            continue
        stop, there = _end_of_properties(data, p.names, at + 4, at + size)
        wanted = [(key, value) for key, value in SET[cls] if key not in there]
        if not wanted:
            continue
        for key in [key for key, _ in wanted] + ["BoolProperty"]:
            if key not in p.names:
                raise SystemExit(f"solid: the map doesn't hold the name {key}")
        tags = b"".join(struct.pack("<6iB", p.names.index(key), 0, p.names.index("BoolProperty"), 0, 0, 0, value) for key, value in wanted)
        body, home = bytearray(data[at:stop] + tags + data[stop:at + size]), len(out)
        # triangles and pictures say where in the file they are: right behind the number that says so
        own = [i for i in range(stop, at + size - 3) if data[i:i + 4] == struct.pack("<I", i + 4)]
        if not own or (cls == "StaticMesh" and len(own) != 1):
            raise SystemExit(f"solid: {name} has {len(own)} places with data")
        for i in own:
            struct.pack_into("<I", body, i - at + len(tags), home + i - at + len(tags) + 4)
        struct.pack_into("<2I", out, entry + 32, len(body), home)
        out += body
    return bytes(out)


def main(argv):
    new = solid(Path(argv[1]).read_bytes())
    Path(argv[2]).write_bytes(new)
    print("the models are solid")


if __name__ == "__main__":
    main(sys.argv)
