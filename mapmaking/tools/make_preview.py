#!/usr/bin/env python3
"""Build the walkable castle preview: one HTML file that opens in a browser.

    python3 tools/make_preview.py [--layout layout/castle.json] [--out preview/castle.html]
                                  [--no-look] [--force]

The page holds the layout and the scripts from preview/src; three.js is fetched
from its CDN, and the detailed models come from models.js next to the page (made
by tools/prep_models.py). The layout is read with tools/layout.py, and the page is
not built while its check() finds problems (--force builds anyway).
"""
import argparse
import importlib.util
import json
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "preview" / "src"
MODELS = ROOT / "preview" / "models.js"
THREE_URL = "https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"
THREE_HASH = "sha512-dLxUelApnYxpLt6K2iomGngnHO83iUvZytA3YjDUCjT0HDOHKXnVYdf3hU4JjM8uEhxf9nD1/ey98U3t2vZ0qQ=="
THREE_TAG = (f'<script src="{THREE_URL}" integrity="{THREE_HASH}" '
             f'crossorigin="anonymous" referrerpolicy="no-referrer"></script>')
SCRIPT_END = re.compile(r"</(script)", re.I)


class Refused(Exception):
    """The layout checker found problems."""

    def __init__(self, problems):
        super().__init__(f"{len(problems)} problem(s) in the layout")
        self.problems = problems


def find_checker():
    """tools/layout.py as a module."""
    path = ROOT / "tools" / "layout.py"
    spec = importlib.util.spec_from_file_location("layout", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def read_layout(path, checker, force=False):
    """The layout as a dict; raises Refused when the checker finds problems."""
    data = checker.load(str(path))
    problems = list(checker.check(data))
    if problems and not force:
        raise Refused(problems)
    return data


def script_json(data):
    """JSON that can sit inside a <script> element: no '<', '>' or '&' as such."""
    text = json.dumps(data, ensure_ascii=True, separators=(",", ":"))
    return text.replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")


def inline(text):
    """Source text that can't end its <script> element early."""
    return SCRIPT_END.sub(r"<\\/\1", text)


def page(layout, src=SRC, look=True, models=False):
    """The whole page as text."""
    src = Path(src)
    extra = [name for name in ("shelf.js", "carve.js", "look.js", "gothic.js", "breach.js", "furnish.js", "heap.js") if look and (src / name).is_file()]
    names = extra + ["mass.js", "cliff.js", "world.js", "engine.js"]
    parts = [
        "<!DOCTYPE html>",
        '<html lang="en">',
        "<head>",
        '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        "<title>Castle preview</title>",
        "<style>html,body{margin:0;height:100%;overflow:hidden;background:#111}</style>",
        THREE_TAG,
        "</head>",
        "<body>",
        f"<script>window.CASTLE_LAYOUT = {script_json(layout)};</script>",
    ]
    if models and look:
        parts.append('<script src="models.js"></script>')
    for name in names:
        text = (src / name).read_text(encoding="utf-8")
        parts.append(f"<script>/* {name} */\n{inline(text)}\n</script>")
    parts += ["</body>", "</html>", ""]
    return "\n".join(parts)


def parse_args(argv):
    parser = argparse.ArgumentParser(description="Build the walkable castle preview (one HTML file).")
    parser.add_argument("--layout", default=str(ROOT / "layout" / "castle.json"), help="layout JSON file")
    parser.add_argument("--out", default=str(ROOT / "preview" / "castle.html"), help="HTML file to write")
    parser.add_argument("--no-look", action="store_true", help="leave out the look and the models (flat colours only)")
    parser.add_argument("--force", action="store_true", help="build even if the layout check finds problems")
    return parser.parse_args(argv)


def main(argv=None):
    args = parse_args(sys.argv[1:] if argv is None else argv)
    try:
        layout = read_layout(args.layout, find_checker(), force=args.force)
    except FileNotFoundError:
        print(f"no layout file: {args.layout}", file=sys.stderr)
        return 1
    except ValueError as e:
        print(f"the layout file is not valid JSON: {args.layout}: {e}", file=sys.stderr)
        return 1
    except Refused as e:
        print(f"not built: {args.layout} has problems (--force builds anyway):", file=sys.stderr)
        for problem in e.problems:
            print(f"  {problem}", file=sys.stderr)
        return 1
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    look, models, beside = not args.no_look, MODELS.is_file(), out.parent / "models.js"
    if look and not models:
        print("no detailed models yet: run tools/get_models.py and then tools/prep_models.py", file=sys.stderr)
    elif look and beside.resolve() != MODELS.resolve():
        shutil.copyfile(MODELS, beside)
    out.write_text(page(layout, look=look, models=models), encoding="utf-8")
    print(f"wrote {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
