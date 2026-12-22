#!/usr/bin/env python3
"""Give the kit the name of your map, in every file that uses it.

    python3 tools/rename_map.py <name> [folder of the kit]

With the name "mill" the map becomes mill_art_p.upk with mill_art_c.upk beside it, and its installer keeps its records in a
folder of its own. Lowercase letters, digits and _, a letter first; without _art_p. Can be run again with another name.
Plans, pictures and packed maps stay as they are. The words players read (the castle is on ...) are yours to change.
"""
import re
import sys
from pathlib import Path

NOTE = ".map_name"              # holds the name the kit has now
FIRST = "castle"
KINDS = {".py", ".js", ".sh", ".bat", ".txt", ".md", ".uc", ".cs", ".swift"}
SKIP = {"install", "download", "build", "assets", "layout", "mod", ".git", "__pycache__"}


def rename(folder, new):
    note = folder / NOTE
    old = note.read_text().strip() if note.exists() else FIRST
    places = [pair for name in {old, FIRST}          # both: files of a newer kit may have been copied over renamed ones
              for pair in ((f"{name}_art", f"{new}_art"), (f"{name}_*", f"{new}_*"), (f"nosgoth-{name}", f"nosgoth-{new}"))]
    find = re.compile(b"|".join(rb"(?<![A-Za-z0-9_])" + re.escape(a.encode()) for a, _ in places))
    become = {a.encode(): b.encode() for a, b in places}
    changed = []
    for path in sorted(folder.rglob("*")):
        inside = path.relative_to(folder)
        if not path.is_file() or path.suffix not in KINDS or SKIP & set(inside.parts) or path.name == Path(__file__).name:
            continue
        data = path.read_bytes()
        out = find.sub(lambda m: become[m[0]], data)
        if out != data:
            path.write_bytes(out)
            changed.append(str(inside))
    note.write_text(new + "\n")
    return changed


def main(argv):
    if len(argv) not in (1, 2) or not re.fullmatch(r"[a-z][a-z0-9_]*", argv[0]) or argv[0].endswith(("_p", "_art")):
        print(__doc__, file=sys.stderr)
        return 2
    folder = Path(argv[1]) if len(argv) == 2 else Path(__file__).resolve().parent.parent
    changed = rename(folder, argv[0])
    print(f"the map is called {argv[0]}_art_p now; changed: {', '.join(changed) or 'nothing'}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
