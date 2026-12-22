#!/usr/bin/env python3
"""Read the header and tables of an Unreal Engine 3 package (.upk).

    python3 tools/upk.py <file>

Written for the package versions Nosgoth uses (860 to 862). It reads plain
packages only. The game's own packages have encrypted tables: those raise
Unreadable, and this tool never tries to decrypt them.
"""
import collections
import json
import struct
import sys
from pathlib import Path
import zlib

TAG = 0x9E2A83C1
MAP_FLAG = 0x00020000
ZLIB, LZO = 1, 2
LONGEST_NAME = 1024


class Unreadable(Exception):
    """The file isn't a package this reader can read."""


def lzo1x_decompress(src):
    """Decompress one LZO1X block."""
    out = bytearray()
    pos = 0
    state = 0  # literals owed after the last copy; 4 means "after a literal run"

    def long_count(pos, base):
        count = 0
        while src[pos] == 0:
            count += 255
            pos += 1
        return count + base + src[pos], pos + 1

    if src[0] > 17:
        count = src[0] - 17
        out += src[1:1 + count]
        pos = 1 + count
        state = 4 if count >= 4 else count
    while True:
        t = src[pos]
        pos += 1
        if t < 16:
            if state == 0:
                count, pos = long_count(pos, 15) if t == 0 else (t, pos)
                count += 3
                out += src[pos:pos + count]
                pos += count
                state = 4
                continue
            if state == 4:
                distance, count = (t >> 2) + (src[pos] << 2) + 2049, 3
            else:
                distance, count = (t >> 2) + (src[pos] << 2) + 1, 2
            pos += 1
            state = t & 3
        elif t >= 64:
            count = (t >> 5) + 1
            distance = ((t >> 2) & 7) + (src[pos] << 3) + 1
            pos += 1
            state = t & 3
        else:
            if t >= 32:
                far, count, base = 0, t & 31, 31
            else:
                far, count, base = (t & 8) << 11, t & 7, 7
            if count == 0:
                count, pos = long_count(pos, base)
            count += 2
            word = src[pos] | src[pos + 1] << 8
            pos += 2
            distance = far + (word >> 2)
            state = word & 3
            if t >= 32:
                distance += 1
            elif distance == 0:
                return bytes(out)
            else:
                distance += 16384
        start = len(out) - distance
        if start < 0:
            raise ValueError("LZO copy reaches before the start")
        for i in range(count):
            out.append(out[start + i])
        if state:
            out += src[pos:pos + state]
            pos += state


class _Reader:
    def __init__(self, data, pos=0):
        self.data = data
        self.pos = pos

    def unpack(self, fmt):
        values = struct.unpack_from(fmt, self.data, self.pos)
        self.pos += struct.calcsize(fmt)
        return values

    def skip(self, count):
        self.pos += count

    def string(self):
        length, = self.unpack("<i")
        if abs(length) > LONGEST_NAME:
            raise ValueError("string too long")
        if length >= 0:
            raw = self.data[self.pos:self.pos + length]
            self.pos += length
            return raw[:-1].decode("latin1")
        raw = self.data[self.pos:self.pos - 2 * length]
        self.pos -= 2 * length
        return raw[:-2].decode("utf-16le")


def _unpack_chunks(data, chunks, method):
    """The package as the engine sees it in memory: header, then each chunk unpacked."""
    if method == ZLIB:
        unpack = zlib.decompress
    elif method == LZO:
        unpack = lzo1x_decompress
    else:
        raise Unreadable(f"compression type {method} isn't supported")
    out = bytearray(data[:chunks[0][0]])
    for at, size, packed_at, _packed_size in chunks:
        _tag, block_size, _packed_total, total = struct.unpack_from("<4I", data, packed_at)
        count = (total + block_size - 1) // block_size
        pos = packed_at + 16 + 8 * count
        part = bytearray()
        for i in range(count):
            packed, _plain = struct.unpack_from("<2I", data, packed_at + 16 + 8 * i)
            part += unpack(data[pos:pos + packed])
            pos += packed
        if len(part) != size:
            raise ValueError("chunk has the wrong size")
        out.extend(bytes(max(0, at - len(out))))
        out[at:at + size] = part
    return bytes(out)


def _first_name_is_text(data, at):
    length, = struct.unpack_from("<i", data, at)
    if not 1 <= length <= LONGEST_NAME:
        return False
    raw = data[at + 4:at + 4 + length]
    return len(raw) == length and raw[-1] == 0 and all(32 <= c < 127 for c in raw[:-1])


class Package:
    """Header fields and tables of one package.

    imports: full name of every imported object, e.g. "Engine.Actor"
    exports: (class, full name) of every object in the package
    places:  (offset, size, where its table entry starts) of every one of them
    """

    def __init__(self, path):
        data, path = (path, "data") if isinstance(path, bytes) else (Path(path).read_bytes(), path)
        try:
            self._read(data)
        except Unreadable as e:
            raise Unreadable(f"{path}: {e}") from None
        except (struct.error, IndexError, ValueError, ArithmeticError, zlib.error) as e:
            raise Unreadable(f"{path}: damaged, cut off, or not plain ({e})") from None

    def _read(self, data):
        r = _Reader(data)
        tag, self.version, self.licensee, _header_size = r.unpack("<IHHI")
        if tag != TAG:
            raise Unreadable("not an Unreal package")
        r.string()  # folder name, "None" in cooked packages
        (self.flags, name_count, name_at, export_count, export_at,
         import_count, import_at) = r.unpack("<7I")
        r.skip(20)  # depends offset, GUID table offset and counts, thumbnail offset
        r.skip(16)  # package GUID
        generations, = r.unpack("<I")
        r.skip(12 * generations)
        self.engine, self.cooker, self.compression, chunk_count = r.unpack("<4I")
        self.is_map = bool(self.flags & MAP_FLAG)
        if chunk_count:
            chunks = [r.unpack("<4I") for _ in range(chunk_count)]
            data = _unpack_chunks(data, chunks, self.compression)

        if name_count and not _first_name_is_text(data, name_at):
            raise Unreadable("the name table isn't plain text (encrypted?)")
        r = _Reader(data, name_at)
        names = []
        for _ in range(name_count):
            names.append(r.string())
            r.skip(8)  # name flags

        def label(index, number):
            if not 0 <= index < len(names):
                raise IndexError("name index out of range")
            return names[index] + (f"_{number - 1}" if number else "")

        r.pos = import_at
        imports = []  # (outer, name)
        for _ in range(import_count):
            _cls_package, _, _cls_name, _, outer, name, number = r.unpack("<7i")
            imports.append((outer, label(name, number)))

        r.pos = export_at
        exports, self.names, self.places = [], names, []  # exports: (class, outer, name)
        for _ in range(export_count):
            start = r.pos
            cls, _super, outer, name, number, _archetype = r.unpack("<6i")
            r.skip(8)  # object flags
            size, offset, _export_flags, net_count = r.unpack("<4I")
            r.skip(4 * net_count + 16 + 4)  # net object counts, package GUID, package flags
            exports.append((cls, outer, label(name, number)))
            self.places.append((offset, size, start))

        def entry(ref):
            """(outer, name) of an object reference: above 0 an export, below 0 an import."""
            if ref > 0:
                return exports[ref - 1][1:]
            if -ref > len(imports):
                raise IndexError("import index out of range")
            return imports[-ref - 1]

        def full_name(ref):
            parts = []
            while ref:
                if len(parts) > len(imports) + len(exports):
                    raise ValueError("objects contain each other")
                ref, name = entry(ref)
                parts.append(name)
            return ".".join(reversed(parts))

        self.imports = [full_name(-i) for i in range(1, len(imports) + 1)]
        self.exports = [("Class" if cls == 0 else entry(cls)[1], full_name(i))
                        for i, (cls, _outer, _name) in enumerate(exports, 1)]


def main(argv):
    if len(argv) < 2:
        print("usage: upk.py <file> [models.json]...", file=sys.stderr)
        return 2
    try:
        p = Package(argv[1])
    except (Unreadable, OSError) as e:
        print(f"upk: {e}", file=sys.stderr)
        return 1
    for field, value in (
            ("version", p.version), ("licensee", p.licensee), ("flags", f"0x{p.flags:08X}"),
            ("engine", p.engine), ("cooker", p.cooker), ("compression", p.compression),
            ("is_map", "yes" if p.is_map else "no"),
            ("imports", len(p.imports)), ("exports", len(p.exports))):
        print(f"{field + ':':<13}{value}")
    counts = collections.Counter(cls for cls, _name in p.exports)
    for cls, count in sorted(counts.items(), key=lambda item: (-item[1], item[0])):
        print(f"{count:>6} {cls}")
    if len(argv) > 2:       # are all the models of those lists in it?
        there = {name.split(".")[-1].lower() for _cls, name in p.exports}
        missing = [m["name"] for f in argv[2:] for m in json.loads(Path(f).read_text()) if m["name"].lower() not in there]
        print("missing: " + ", ".join(missing[:5]) + (f" and {len(missing) - 5} more" if len(missing) > 5 else "") if missing else "every model is there")
        return 1 if missing else 0
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
