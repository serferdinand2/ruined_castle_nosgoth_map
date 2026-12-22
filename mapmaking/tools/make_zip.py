#!/usr/bin/env python3
"""The zip to send to a friend on Windows.

    python3 tools/make_zip.py [mod folder] [out folder]

Writes <out>/nosgoth-castle-<version>.zip with the mod's .upk files, castle.bat, README.txt and version.txt.
<version> is what castle.sh shows: the first 8 characters of a SHA-256 over all of the mod's .upk files.
It stops, and writes nothing, if a file holds anything personal: this Mac's user name, a home folder,
an email address or a Steam ID.
"""
import getpass
import hashlib
import re
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
import flatten_upk  # noqa: E402

MAP = "castle_art_p.upk"
WHEN = (2026, 1, 1, 0, 0, 0)        # one date for every file, so the same files give the same zip

# a domain begins and ends with a letter or digit (RFC 1123): numbers in a walking map once read "..-..-.@-...." as text
EMAIL = re.compile(rb"[A-Za-z0-9._%+-]{3,}@[A-Za-z0-9][A-Za-z0-9-]+[A-Za-z0-9]\.[a-z]{2,6}(?![A-Za-z0-9])")
STEAM_ID = re.compile(rb"(?<![0-9])7656119[0-9]{10}(?![0-9])")


def personal(data):
    """What kinds of personal detail the bytes hold; never the detail itself.

    Looked for in any capitals, and also in text that is stored with two bytes a letter: without its empty bytes
    such text reads like any other.
    """
    user = getpass.getuser().lower().encode()
    found = []
    for view in (data, data.replace(b"\0", b"")):
        low = view.lower()
        hits = {"the Mac's user name": user in low, "a home folder": b"/users/" in low or b"\\users\\" in low,
                "an email address": bool(EMAIL.search(low)), "a Steam ID": bool(STEAM_ID.search(low))}
        found += [what for what, hit in hits.items() if hit and what not in found]
    return found


def readable(name, data):
    """The bytes to look through. A package may be stored compressed, and then nothing in it can be seen as it is."""
    if not name.endswith(".upk"):
        return data
    try:
        return flatten_upk.flatten(data)
    except (SystemExit, Exception):
        raise SystemExit(f"{name} can't be read as a package, so nobody can say what is in it: nothing was written") from None


def windows_text(text, version):
    return text.replace("@VERSION@", version).replace("\r\n", "\n").replace("\n", "\r\n").encode("ascii")


def build(mod, windows, out):
    """Make the zip and return its path."""
    mod, windows, out = Path(mod), Path(windows), Path(out)
    packages = sorted(mod.glob("castle_*.upk"))
    if not (mod / MAP).is_file():
        raise SystemExit(f"no {MAP} in the mod folder")
    version = hashlib.sha256("".join(f"{hashlib.sha256(p.read_bytes()).hexdigest()}  {p.name}\n" for p in packages).encode()).hexdigest()[:8]
    files = {p.name: p.read_bytes() for p in packages}
    files["castle.bat"] = windows_text((windows / "castle.bat").read_text(), version)
    files["README.txt"] = windows_text((windows / "README.txt").read_text(), version)
    files["version.txt"] = windows_text(version + "\n", version)
    for name, data in files.items():
        found, inside = personal(data), readable(name, data)       # the bytes that are sent, and what unpacking them gives
        if inside is not data:
            found += [what for what in personal(inside) if what not in found]
        if found:
            raise SystemExit(f"{name} holds {' and '.join(found)}: nothing was written")
    out.mkdir(parents=True, exist_ok=True)
    path = out / f"nosgoth-castle-{version}.zip"
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for name in sorted(files):
            info = zipfile.ZipInfo(name, WHEN)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            z.writestr(info, files[name])
    return path


def main(argv):
    mod = Path(argv[1]) if len(argv) > 1 else ROOT / "mod"
    out = Path(argv[2]) if len(argv) > 2 else ROOT / "build" / "zip"
    path = build(mod, ROOT / "windows", out)
    with zipfile.ZipFile(path) as z:
        inside = sum(i.file_size for i in z.infolist())
    print(f"{path.name}: {path.stat().st_size / 1e6:.1f} MB to send, {inside / 1e6:.1f} MB unpacked")
    print(path)


if __name__ == "__main__":
    main(sys.argv)
