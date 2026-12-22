#!/usr/bin/env python3
"""Store a plain package in compressed pieces, the way the game stores its own: pack_upk.py <in.upk> <out.upk>

The game's packages say zlib, and its shader cache is laid out exactly like this: the tables of names and
objects are one piece, then come the objects, never one cut in two, in pieces of up to a megabyte. Each
piece is zlib in blocks of 128 KB. (The editor's packer writes LZO, and the game hangs on that.)
A map is about half as big this way. flatten_upk.py is the way back.
"""
import struct
import sys
import zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import mapfile  # noqa: E402
from upk import TAG, ZLIB, _Reader  # noqa: E402

STORE_COMPRESSED = 0x02000000
BLOCK = 0x20000          # bytes that are squeezed together
PIECE = 1 << 20          # the most that objects share; a bigger object is a piece of its own


def piece(data):
    """one piece: its header, the sizes of its blocks, the blocks"""
    blocks = [data[i:i + BLOCK] for i in range(0, len(data), BLOCK)]
    packed = [zlib.compress(b) for b in blocks]
    return (struct.pack("<4I", TAG, BLOCK, sum(map(len, packed)), len(data))
            + b"".join(struct.pack("<2I", len(p), len(b)) for p, b in zip(packed, blocks)) + b"".join(packed))


def pack(data):
    r = _Reader(data)
    if r.unpack("<I")[0] != TAG:
        raise SystemExit("not an Unreal package")
    r.skip(8)
    r.string()
    flags_at = r.pos
    flags, = r.unpack("<I")
    r.skip(24 + 20 + 16)          # tables, offsets, GUID
    generations, = r.unpack("<I")
    r.skip(12 * generations + 8)  # and the versions of engine and cooker
    method_at = r.pos
    if r.unpack("<2I") != (0, 0) or flags & STORE_COMPRESSED:
        raise SystemExit("pack: the package is compressed already")
    m = mapfile.MapFile(data)
    if not method_at + 8 <= m.name_at <= method_at + 8 + 4096:
        raise SystemExit("pack: unknown header layout")
    # where the pieces begin: the tables, then objects for as long as they fit
    cuts, starts = [m.name_at, m.start], sorted(at for at, _, _ in m.package.places if at > m.start)
    for at, following in zip(starts, starts[1:] + [len(data)]):
        if following - cuts[-1] > PIECE and at > cuts[-1]:
            cuts.append(at)
    cuts.append(len(data))
    cuts = [c for i, c in enumerate(cuts) if i == 0 or c > cuts[i - 1]]
    pieces = [piece(data[a:b]) for a, b in zip(cuts, cuts[1:])]
    rest = data[method_at + 8:m.name_at]
    pos, table = method_at + 8 + 16 * len(pieces) + len(rest), b""
    for a, b, packed in zip(cuts, cuts[1:], pieces):
        table += struct.pack("<4I", a, b - a, pos, len(packed))
        pos += len(packed)
    head = bytearray(data[:method_at])
    struct.pack_into("<I", head, flags_at, flags | STORE_COMPRESSED)
    return bytes(head) + struct.pack("<2I", ZLIB, len(pieces)) + table + rest + b"".join(pieces)


def main(argv):
    data = Path(argv[0]).read_bytes()
    out = pack(data)
    Path(argv[1]).write_bytes(out)
    print(f"the map is packed: {len(data) / 1e6:.1f} MB -> {len(out) / 1e6:.1f} MB")


if __name__ == "__main__":
    main(sys.argv[1:])
