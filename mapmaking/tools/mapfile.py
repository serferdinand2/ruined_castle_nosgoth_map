"""Change a packed map: add words, references and objects, or give an object a new body. No editor needed.

    m = MapFile(data)
    ref = m.use("Engine", "StaticMesh", "OP_Props.Meshes.RopeHanging_02")       something that is in memory when the map loads
    new = m.add("Engine.StaticMeshActor", outer, "StaticMeshActor_1", body)     a new object
    m.change(index, body)
    data = m.write()

A reference is a number: above 0 an object of the map, below 0 one from somewhere else, 0 nothing.
"""
import re
import struct
from array import array

import upk

HEADER_SIZE = 8
COUNTS = 12 + 4 + 5          # where the counts begin: behind the folder name "None"
DEPENDS_AT = COUNTS + 7 * 4
GENERATIONS = COUNTS + 12 * 4 + 16          # behind the offsets and the map's own number
ACTOR, PART = 0x02070001, 0x00070001        # flags of an actor (it has a script state) and of anything else
EXTRA = {"StructProperty": 8, "ByteProperty": 8, "BoolProperty": 1}


def split_name(text):
    """(word, number) the way the engine keeps a name"""
    m = re.fullmatch(r"(.+)_(0|[1-9]\d{0,8})", text)
    return (m[1], int(m[2]) + 1) if m else (text, 0)


def places(data, start):
    """Where the data says where in the file it is: numbers that point right behind themselves."""
    found = []
    for k in range(start, start + 4):
        numbers = array("I", data[k:k + (len(data) - k) // 4 * 4])
        found += [k + 4 * i for i, (n, own) in enumerate(zip(numbers, range(k + 4, len(data) + 8, 4))) if n == own]
    return found


class MapFile:
    def __init__(self, data):
        p = self.package = upk.Package(data)
        self.data, self.names = data, list(p.names)
        self._words = {n: i for i, n in enumerate(p.names)}
        (self.flags, self._n_names, self.name_at, self._n_exports, self.export_at, self._n_imports,
         self.import_at, self.depends_at, self.guids_at) = struct.unpack_from("<9I", data, COUNTS)
        self.start, = struct.unpack_from("<I", data, HEADER_SIZE)
        if (p.compression or not self.name_at < self.import_at < self.export_at < self.depends_at < self.start
                or self.start - self.depends_at != 4 * self._n_exports):
            raise SystemExit("the map looks different than expected")
        self._imports, self._uses = bytearray(data[self.import_at:self.export_at]), {n: -1 - i for i, n in enumerate(p.imports)}
        self._added, self._changed = [], {}        # [entry, body], {index: body}
        generations, = struct.unpack_from("<I", data, GENERATIONS)
        self._latest = GENERATIONS + 4 + 12 * (generations - 1)
        self._net, = struct.unpack_from("<I", data, self._latest + 8)

    # ---- pieces of a body ----
    def name(self, text):
        word, number = split_name(text)
        if word not in self._words:
            self._words[word] = len(self.names)
            self.names.append(word)
        return struct.pack("<2i", self._words[word], number)

    def prop(self, key, kind, value, struct_name=None):
        if kind == "BoolProperty":
            return self.name(key) + self.name(kind) + struct.pack("<2iB", 0, 0, bool(value))
        return self.name(key) + self.name(kind) + struct.pack("<2i", len(value), 0) + (self.name(struct_name) if struct_name else b"") + value

    def refs(self, key, refs):
        return self.prop(key, "ArrayProperty", struct.pack(f"<{1 + len(refs)}i", len(refs), *refs))

    def ref(self, key, ref):
        return self.prop(key, "ObjectProperty", struct.pack("<i", ref))

    def none(self):
        return self.name("None")

    def find(self, cls):
        """Index of the first object of that class."""
        return next(i for i, (c, _) in enumerate(self.package.exports) if c == cls)

    def body(self, index):
        at, size, _ = self.package.places[index]
        return self._changed.get(index, self.data[at:at + size])

    def properties(self, body, pos):
        """[(name, from, to)] and where the list ends"""
        found = []
        while True:
            key, = struct.unpack_from("<i", body, pos)
            if self.names[key] == "None":
                return found, pos
            _, _, kind, _, size = struct.unpack_from("<5i", body, pos)
            end = pos + 24 + EXTRA.get(self.names[kind], 0) + size
            found.append((self.names[key], pos, end))
            pos = end

    # ---- objects ----
    def number(self):
        """The next free number by which players' computers speak about an object of this map."""
        self._net += 1
        return self._net - 1

    def rename(self, old, new):
        """The name `old` reads `new` from now on, everywhere it is used. `old` itself is free again."""
        self.names[self.names.index(old)] = new
        self._words[new] = self._words.pop(old)

    def use(self, package, cls, path, home=None):
        """Reference to an object outside the map; cls is its class, found in `package`.
        What it belongs to is a package or a group in one, or else `home`."""
        if path not in self._uses:
            outer, _, name = path.rpartition(".")
            home = home if home is not None else self.use("Core", "Package", outer) if outer else 0
            self._imports += self.name(package) + self.name(cls) + struct.pack("<i", home) + self.name(name)
            self._uses[path] = -len(self._imports) // 28
        return self._uses[path]

    def add(self, cls, outer, name, body, archetype=0, flags=PART):
        """A new object; cls is a reference to its class. The body may be a function that gets the object's own reference."""
        ref = self._n_exports + len(self._added) + 1
        entry = struct.pack("<3i", cls, 0, outer) + self.name(name) + struct.pack("<i2I", archetype, 0, flags) + bytes(4 * 4 + 16 + 4)
        self._added.append([bytearray(entry), None])
        self._added[ref - self._n_exports - 1][1] = body(ref) if callable(body) else body
        return ref

    def change(self, index, body):
        self._changed[index] = body

    def refill(self, ref, body):
        """A new body for an object that add() made: one that names objects made after it."""
        self._added[ref - self._n_exports - 1][1] = body

    def write(self):
        """The file again. Its tables are longer now, so everything behind them moves."""
        table = b"".join(struct.pack("<i", len(n) + 1) + n.encode("latin1") + b"\0" + struct.pack("<2I", 0, 0x00070010) for n in self.names)
        count = self._n_exports + len(self._added)
        import_at = self.name_at + len(table)
        export_at = import_at + len(self._imports)
        entries = bytearray(self.data[self.export_at:self.depends_at])
        depends_at = export_at + len(entries) + sum(len(e) for e, _ in self._added)
        start = depends_at + 4 * count
        by = start - self.start
        rest = bytearray(self.data[self.start:])
        for i in places(self.data, self.start):
            struct.pack_into("<I", rest, i - self.start, i + 4 + by)
        pos, more = start + len(rest), []
        for i, (at, size, entry) in enumerate(self.package.places):
            at += by
            if i in self._changed:
                at, size = pos, len(self._changed[i])
                more.append(self._changed[i])
                pos += size
            struct.pack_into("<2I", entries, entry - self.export_at + 32, size, at)
        for entry, body in self._added:
            struct.pack_into("<2I", entry, 32, len(body), pos)
            entries += entry
            more.append(body)
            pos += len(body)
        head = bytearray(self.data[:self.name_at])
        struct.pack_into("<I", head, HEADER_SIZE, start)
        struct.pack_into("<9I", head, COUNTS, self.flags, len(self.names), self.name_at, count, export_at, len(self._imports) // 28,
                         import_at, depends_at, self.guids_at + by)
        struct.pack_into("<3I", head, self._latest, count, len(self.names), self._net)
        return bytes(head) + table + bytes(self._imports) + entries + bytes(4 * count) + rest + b"".join(more)
