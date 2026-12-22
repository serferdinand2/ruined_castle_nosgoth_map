#!/usr/bin/env python3
"""Finish a packed map: how deep people may fall, and which other maps belong to it.

    python3 tools/world.py <in.upk> <out.upk> <height where people die, in units> [part]...

The parts are maps too. The game loads them in this order, behind the map itself (which must hold the start points).
Parts of the game's own maps come first: their materials and models are then in memory, and a part of ours
behind them can use them without holding a copy. The editor can't set these things from a command.
"""
import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from mapfile import MapFile  # noqa: E402

PART = "LevelStreamingAlwaysLoaded"
INFO_PROPERTIES = 26         # an actor's properties begin behind the state of its script and its number


def build(data, parts, kill_z):
    m = MapFile(data)
    refs = [m.add(m.use("Core", "Class", f"Engine.{PART}"), m.find("World") + 1, f"{PART}_{i}",
                  struct.pack("<i", -1) + m.prop("PackageName", "NameProperty", m.name(part)) + m.none())
            for i, part in enumerate(parts)]
    index = m.find("WorldInfo")
    info = m.body(index)
    found, end = m.properties(info, INFO_PROPERTIES)
    kept = b"".join(info[a:b] for key, a, b in found if key not in ("KillZ", "StreamingLevels"))
    more = m.prop("KillZ", "FloatProperty", struct.pack("<f", kill_z)) + (m.refs("StreamingLevels", refs) if refs else b"")
    m.change(index, info[:INFO_PROPERTIES] + kept + more + info[end:])
    return m.write()


def main(argv):
    Path(argv[1]).write_bytes(build(Path(argv[0]).read_bytes(), argv[3:], float(argv[2])))
    print("the map is finished" + "".join(f", with {part}" for part in argv[3:]))


if __name__ == "__main__":
    main(sys.argv[1:])
