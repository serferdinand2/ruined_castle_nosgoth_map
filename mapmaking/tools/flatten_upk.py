#!/usr/bin/env python3
"""Store a package plain instead of compressed, in place.

    python3 tools/flatten_upk.py <package.upk>

The editor's cooker compresses maps (LZO). Nosgoth hangs while it reads such a
file; the community mod's packages, which it loads, are all plain.
"""
import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from upk import TAG, _Reader, _unpack_chunks  # noqa: E402

STORE_COMPRESSED = 0x02000000


def flatten(data):
    """The bytes of the same package without compression."""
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
    method, count = r.unpack("<2I")
    if not count:
        return data
    chunks = [r.unpack("<4I") for _ in range(count)]
    # All offsets in the package count from a file without the list of pieces.
    head = bytearray(data[:method_at] + struct.pack("<2I", 0, 0) + data[r.pos:chunks[0][2]])
    if len(head) != chunks[0][0]:
        raise SystemExit("unknown header layout")
    struct.pack_into("<I", head, flags_at, flags & ~STORE_COMPRESSED)
    return bytes(head) + _unpack_chunks(data, chunks, method)[len(head):]


def main(argv):
    if len(argv) != 1:
        print(__doc__, file=sys.stderr)
        return 2
    path = Path(argv[0])
    path.write_bytes(flatten(path.read_bytes()))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
