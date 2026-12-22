"""Download the free models the castle uses, as listed in assets/polyhaven.json.

    python3 tools/get_models.py

They come from Poly Haven and are CC0: free to use, change and pass on. They
are saved in assets/polyhaven/, which git leaves out. Every file is checked
against the checksum in the list; files that are already right are kept.
"""
import hashlib
import json
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path, PurePosixPath

HERE = Path(__file__).resolve().parent.parent
LIST = HERE / "assets" / "polyhaven.json"
HOME = HERE / "assets" / "polyhaven"
SITE = "https://dl.polyhaven.org/"
KINDS = {".gltf", ".bin", ".jpg", ".png"}


class Refused(Exception):
    """The list asks for something this tool won't do, or a file isn't what the list says."""


def check(entry):
    path = PurePosixPath(entry["path"])
    if path.is_absolute() or ".." in path.parts:
        raise Refused(f"path outside the folder: {path}")
    if path.suffix not in KINDS:
        raise Refused(f"not a kind of file we use: {path}")
    if not entry["url"].startswith(SITE):
        raise Refused(f"address isn't the models' site: {entry['url']}")


def right(data, entry):
    return len(data) == entry["size"] and hashlib.md5(data).hexdigest() == entry["md5"]


def fetch_one(url):
    # curl, because Python from python.org has no certificates until you install them
    done = subprocess.run(["curl", "-fsS", "--proto", "=https", "-m", "120", "-A", "asset-list-reader", url],
                          capture_output=True)
    if done.returncode:
        raise OSError(done.stderr.decode(errors="replace").strip())
    return done.stdout


def get(files, home, fetch=fetch_one):
    """Save the listed files under home. Returns how many were fetched."""
    for entry in files:
        check(entry)

    def one(entry):
        place = home / entry["path"]
        if place.is_file() and right(place.read_bytes(), entry):
            return 0
        data = fetch(entry["url"])
        if not right(data, entry):
            raise Refused(f"wrong size or checksum: {entry['path']}")
        place.parent.mkdir(parents=True, exist_ok=True)
        place.write_bytes(data)
        return 1

    with ThreadPoolExecutor(4) as pool:
        return sum(pool.map(one, files))


def main():
    files = json.loads(LIST.read_text())["files"]
    try:
        fetched = get(files, HOME)
    except (Refused, OSError) as problem:
        print(f"get_models: {problem}", file=sys.stderr)
        return 1
    print(f"{len(files)} files in {HOME.relative_to(HERE)}, {fetched} fetched now")
    return 0


if __name__ == "__main__":
    sys.exit(main())
