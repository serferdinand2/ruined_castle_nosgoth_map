#!/usr/bin/env python3
"""Unpack the Unreal editor's installer without running it.

    python3 -I tools/unpack_udk.py <UDKInstall-2012-07-BETA2.exe> <new folder>

The installer is a zip with a small Windows program in front. Nothing from it is
run here. The DirectX and Visual C++ files the editor needs sit in another zip
inside (Binaries/Redist/UE3Redist.exe), which is unpacked to <new folder>/Redist.
"""
import sys
import zipfile
from pathlib import Path


def unpack(archive, folder):
    """Unpack a zip into a folder; refuses names that lead outside it."""
    folder = Path(folder).resolve()
    with zipfile.ZipFile(archive) as z:
        for item in z.infolist():
            target = (folder / item.filename.replace("\\", "/")).resolve()
            if folder != target and folder not in target.parents:
                raise SystemExit(f"{item.filename!r} leads outside the folder; nothing more is unpacked")
            if item.is_dir() or item.filename.endswith(("/", "\\")):
                target.mkdir(parents=True, exist_ok=True)
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            with z.open(item) as src, open(target, "wb") as dst:
                while block := src.read(1 << 20):
                    dst.write(block)
        return len(z.infolist())


def main(argv):
    if len(argv) != 2:
        print(__doc__, file=sys.stderr)
        return 2
    folder = Path(argv[1])
    if folder.exists():
        print(f"{folder} is there already", file=sys.stderr)
        return 1
    print(unpack(argv[0], folder), "files from the installer")
    redist = folder / "Binaries" / "Redist" / "UE3Redist.exe"
    if redist.is_file():
        print(unpack(redist, folder / "Redist"), "files from UE3Redist.exe")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
