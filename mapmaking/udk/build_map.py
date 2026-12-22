#!/usr/bin/env python3
"""A layout becomes a map the game can load. For Windows, and for a Mac with Wine (udk/env.sh).

    python udk/build_map.py setup                                once, after installing the editor, and again when udk/classes changed
    python udk/build_map.py layout/first.json [folder]           -> <folder>/<name>_art_p.upk and <name>_art_c.upk (default: mod)
    python udk/build_map.py layout/first.json [folder] --light 3 the same with the light at its final quality

The editor is expected in udk/install/udk (a link to its real folder will do). Its window opens and closes by itself several
times; leave it alone, and keep the game closed. A step runs again only when something before it changed. A layout with only
"solids" becomes plain blocks, which takes 3 minutes. What each step does: the guide's part "What the build does".
"""
import hashlib
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
import make_t3d  # noqa: E402

NAME = "castle_art_p"
PART = "castle_art_c"                    # the second package: what is made of the game's own things
PARTS = ["bt_docks_game", PART]          # loaded with the map, in this order: a map of the game that brings those things, then ours
UNITS = 64                               # Unreal units in a metre
B = ROOT / "build"
UDK = ROOT / "udk" / "install" / "udk"
BIN, GAME, CONFIG = UDK / "Binaries" / "Win32", UDK / "UDKGame", UDK / "UDKGame" / "Config"
LOG = GAME / "Logs" / "Launch.log"
DRIVE = ROOT / "udk" / "drive"
WINDOWS = os.name == "nt"


def stop(why):
    sys.exit(f"stopped: {why}")


# --- our own tools ---

def tool(name, *args, out=None):
    """Run one of tools/*.py or tools/*.js; `out` is the file its output goes to."""
    program = [sys.executable, "-X", "utf8"] if name.endswith(".py") else ["node"]
    done = subprocess.run([*program, str(ROOT / "tools" / name), *map(str, args)], cwd=ROOT, stdout=subprocess.PIPE)
    if done.returncode:
        stop(f"{name} failed")
    if out:
        Path(out).write_bytes(done.stdout.replace(b"\r\n", b"\n"))
    else:
        print(done.stdout.decode(errors="replace"), end="")


# --- the editor: Windows programs, started as they are or through Wine ---

def win(path):
    """The path as a Windows program reads it."""
    return str(path) if WINDOWS else "Z:" + str(path).replace("/", "\\")


def start(program, *args, cwd=BIN, **more):
    if WINDOWS:
        return subprocess.Popen([str(program), *args], cwd=cwd, **more)
    how = "editor" + "".join(f" {shlex.quote(a)}" for a in args[1:]) if args[:1] == ("editor",) else shlex.join(["wine", str(program), *args])
    more.setdefault("stderr", subprocess.DEVNULL)
    return subprocess.Popen(["bash", "-c", f"source {shlex.quote(str(ROOT / 'udk' / 'env.sh'))}; cd {shlex.quote(str(cwd))}; {how}"], **more)


def log(since=0):
    """What the editor has written to its log, from the byte `since` on."""
    try:
        with open(LOG, "rb") as f:
            f.seek(since)
            return f.read().decode("latin-1").replace("\r", "")
    except OSError:
        return ""


def setting(file, key, value):
    text = file.read_bytes().decode("latin-1")
    new, count = re.subn(rf"(?m)^{key}=[^\r\n]*", f"{key}={value}", text)
    if not count:
        stop(f"{file.name} has no line {key}=. Start the editor once by hand, close it, and try again")
    if new != text:
        file.write_bytes(new.encode("latin-1"))


def commandlet(*args, seconds):
    """One of the editor's jobs without a window. Its helpers can outlive it, so its last line says when it is done."""
    out = B / "commandlet.txt"
    with open(out, "wb") as f:
        p = start(BIN / "UDK.com", *args, "-unattended", "-nullrhi", stdout=f)
        end = time.time() + seconds
        while time.time() < end and p.poll() is None and b"Execution of commandlet took" not in out.read_bytes():
            time.sleep(0.5)
    text = out.read_text(encoding="latin-1")
    if "Execution of commandlet took" not in text:
        stop(f"the editor's {args[0]} did not finish, see {out}")
    for line in sorted({s.split("] ")[-1] for s in text.splitlines() if re.search(r"\bError\b|error\(s\)", s)})[:20]:
        print("  " + line[:200])


def driver():
    """drive.exe types commands into the editor's window. It is compiled from drive.cs by the .NET that Windows has."""
    exe, source = DRIVE / "drive.exe", DRIVE / "drive.cs"
    if exe.exists() and exe.stat().st_mtime > source.stat().st_mtime:
        return exe
    home = Path(os.environ["WINDIR"]) if WINDOWS else ROOT / "udk" / "install" / "prefix" / "drive_c" / "windows"
    compilers = sorted((home / "Microsoft.NET" / "Framework").glob("v4*/csc.exe"))
    if not compilers:
        stop("no .NET Framework 4 (csc.exe): turn it on in Windows' features")
    start(compilers[0], "/nologo", "/out:drive.exe", "drive.cs", cwd=DRIVE).wait()
    return exe if exe.exists() else stop("drive.cs could not be compiled")


def close(editor):
    if WINDOWS:
        subprocess.run(["taskkill", "/f", "/t", "/pid", str(editor.pid)], stdout=subprocess.DEVNULL)
    else:
        subprocess.run(["pkill", "-f", "UDK.exe editor"])
    try:
        editor.wait(60)
    except subprocess.TimeoutExpired:
        pass


def window(commands, save, light=0):
    """Open the editor, type the commands into the box at the bottom, wait for its autosave, keep that as `save`, close it.
    A fresh editor every time: it refuses to make a map of the same name twice. @<file> stands for the lines of a file."""
    user = CONFIG / "UDKEditorUserSettings.ini"
    for key, value in (("AutoSaveTimeMinutes", 1), ("bUseLightmass", "true"), ("QualityLevel", light)):
        setting(user, key, value)
    exe, began = driver(), time.time()
    editor = start(BIN / "UDK.exe", "editor", "-nosplash", "-forcelogflush", stdout=subprocess.DEVNULL)
    try:
        for _ in range(180):
            time.sleep(1)
            if LOG.exists() and LOG.stat().st_mtime >= began and "TIMER ALL OF INIT" in log():
                break
        else:
            stop("the editor did not start")
        start(exe, "wait", "60", cwd=DRIVE).wait()
        at = LOG.stat().st_size
        said = start(exe, "say", *commands, cwd=DRIVE).wait()
        text = log(at)
        said_what = save.parent / "editor.txt"             # dev/nav/seeds.py counts lines in the one of the step "paths"
        said_what.write_text("\n".join(s for s in text.splitlines() if "Cmd: MARK" not in s), encoding="utf-8")
        if said:
            stop(f"the editor did not take a command, see {said_what}")
        if "Failed to compile" in text:
            stop("a material doesn't work")
        done = time.time()                  # an autosave from before this moment would be unfinished work
        for _ in range(900):
            made = [f for f in (GAME / "Autosaves").glob(f"{save.stem}_Auto*.udk") if f.stat().st_mtime > done and f.stat().st_size]
            if made:
                time.sleep(2)
                shutil.copyfile(max(made, key=lambda f: f.stat().st_mtime), save)
                return text
            time.sleep(1)
        stop("the editor did not save")
    finally:
        close(editor)


def setup():
    """The editor learns the game's own class names and our body sizes, and keeps pictures and light inside the map."""
    source, ini = UDK / "Development" / "Src", CONFIG / "DefaultEngineUDK.ini"
    text = ini.read_bytes().decode("latin-1")
    for package in sorted(p for p in (ROOT / "udk" / "classes").iterdir() if p.is_dir()):
        there = source / package.name / "Classes"
        there.mkdir(parents=True, exist_ok=True)
        for file in package.glob("*.uc"):
            shutil.copyfile(file, there / file.name)
        for line, behind in ((f"+ModEditPackages={package.name}", "+EditPackages=UTEditor"), (f"+Package={package.name}", "+Package=UI_Fonts")):
            if line not in text:
                text = re.sub(rf"(?m)^({re.escape(behind)}\r?\n)", lambda m, line=line: m[1] + line + "\r\n", text, count=1)
                if line not in text:
                    stop(f"{ini.name} has no line {behind}")
    ini.write_bytes(text.encode("latin-1"))
    for file in (CONFIG / "DefaultEngine.ini", CONFIG / "UDKEngine.ini"):
        if file.exists():
            setting(file, "ScoutClassName", "castle_editor.CastleScout")
    B.mkdir(exist_ok=True)
    commandlet("make", seconds=600)
    for package in ("BCMPGame", "castle_editor"):
        if not (GAME / "Script" / f"{package}.u").exists():
            stop(f"{package}.u was not compiled, see {B / 'commandlet.txt'}")
    print("the editor is ready")


def cook(map_file, out):
    """Pack the map for the game, with its pictures and light inside it, and store it plain."""
    home = GAME / "Content" / "Maps" / "Castle"
    home.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(map_file, home / f"{NAME}.udk")
    setting(CONFIG / "UDKEngine.ini", "UseTextureFileCache", "FALSE")
    setting(CONFIG / "UDKEngine.ini", "AllowStreamingLightmaps", "False")
    packed, began = GAME / "CookedPCConsole" / f"{NAME}.upk", time.time()
    commandlet("CookPackages", "-platform=PCConsole", NAME, seconds=3600)
    if not packed.exists() or packed.stat().st_mtime < began - 2:
        stop(f"the map was not packed, see {B / 'commandlet.txt'}")
    shutil.copyfile(packed, out)
    tool("flatten_upk.py", out)


# --- the build ---

def digest(*things):
    h = hashlib.sha256()
    for thing in things:
        h.update(thing.read_bytes() if isinstance(thing, Path) else str(thing).encode())
        h.update(b"\0")
    return h.hexdigest()


def step(name, key, commands):
    """One visit to the editor. Its map is kept with the fingerprint of what went into it."""
    save, note = B / "geo" / name / f"{NAME}.udk", B / "geo" / name / "fingerprint"
    if not (save.exists() and note.exists() and note.read_text() == key):
        print(f"{name} ...", flush=True)
        save.parent.mkdir(parents=True, exist_ok=True)
        began = time.time()
        window(commands, save)
        note.write_text(key)
        print(f"{name}: {(time.time() - began) / 60:.1f} minutes")
    return save


def load(file):
    return f"MAP LOAD FILE={win(file)}"


def add(file):
    return f"MAP IMPORTADD FILE={win(file)}"


def imports(kind, files, to):
    """A list of commands that bring files into the map's package. The first import after a start gets lost, so it goes in twice."""
    one = lambda kind, file, name: f"NEW {kind} FILE={win(file)} PACKAGE={NAME} NAME={name}"          # noqa: E731
    mesh = next(f for f in [*files, *sorted((B / "models").glob("*.ase"))] if f.suffix == ".ase")
    to.write_text("\n".join([one("STATICMESH", mesh, "first")] + [one(kind, f, f.stem) for f in files]) + "\n")
    return f"@{win(to)}"


def rooms(layout, out, light):
    loaded, models, stones, scene, breaks = B / "loaded.json", B / "models", B / "stones", B / "scene", B / "breaks"
    tool("layout.py", "--loaded", layout, out=loaded)
    tool("game_mesh.js", loaded, models, UNITS)
    tool("game_breakable.js", loaded, breaks, UNITS)
    tool("game_blocks.js", loaded, B / "blocks.json")
    text, lamps = B / f"{NAME}.t3d", B / "light.t3d"
    tool("make_t3d.py", layout, UNITS, "--modelled", B / "blocks.json", out=text)
    tool("make_t3d.py", layout, UNITS, "--light", out=lamps)
    tool("make_preview.py", "--layout", layout, "--force")
    tool("game_scene.js", loaded, scene, models, UNITS)
    tool("game_stones.py", stones, scene)
    tool("game_sky.js", stones, models, UNITS)
    tool("game_plan.js", loaded, stones)
    tool("make_t3d.py", "--place", models / "models.json", out=B / "models.t3d")

    meshes = [models / f"{m['name']}.ase" for m in json.loads((models / "models.json").read_text(encoding="utf-8"))]
    materials = stones / "materials.t3d"
    pictures = [stones / f"{n}.tga" for n in sorted(set(re.findall(rf"Texture2D'{NAME}\.(\w+)'", materials.read_text(encoding="utf-8"))))]
    walls = sorted(breaks.glob("*.ase")) if json.loads((breaks / "models.json").read_text(encoding="utf-8")) else []
    empty = B / "empty.t3d"
    empty.write_text(f"Begin Map Name={NAME}\n   Begin Level NAME=PersistentLevel\n   End Level\nEnd Map\n")
    rebuild = "MAP REBUILD ALLVISIBLE"

    k = digest(materials, *pictures)
    done = step("pictures", k, [f"MAP IMPORT FILE={win(empty)}", imports("TEXTUREFACTORY", pictures, B / "pictures.txt"), add(materials), rebuild])
    k = digest(k, B / "models.t3d", *meshes)
    done = step("raw", k, [load(done), imports("STATICMESH", meshes, B / "models.txt"), add(B / "models.t3d"), rebuild])
    solid = B / "geo" / f"{NAME}.udk"
    tool("solid.py", done, solid)
    k = digest(k, solid, text, *walls, *sorted((ROOT / "udk" / "classes").glob("*/*.uc")))
    # the editor keeps a mesh only if the step that imports it uses it: the stone of walls that break is placed in this step
    more = [imports("STATICMESH", walls, B / "breaks.txt")] if walls else []
    done = step("paths", k, [load(solid), *more, add(text), rebuild, "BUILDPATHS"])
    print("light ...", flush=True)
    lit = B / "geo" / "light" / f"{NAME}.udk"
    lit.parent.mkdir(parents=True, exist_ok=True)
    window([load(done), add(lamps), "BUILDLIGHTING"], lit, light)

    up, final = make_t3d.UP, out / f"{NAME}.upk"
    cook(lit, final)
    tool("world.py", final, B / "whole.upk", (make_t3d.sorter.BOTTOM - 20) * UNITS + up, *PARTS)
    tool("slim.py", B / "whole.upk", B / "slim.upk")
    tool("game_climb.js", loaded, scene / "climb.json")
    tool("climb.py", B / "slim.upk", final, scene / "climb.json", UNITS, up)
    tool("make_t3d.py", layout, "--rules", out=B / "rules.json")
    if json.loads((B / "rules.json").read_text()):
        tool("kismet.py", final, final, B / "rules.json")
    tool("borrow.py", ROOT / "tests" / "empty_world.upk", out / f"{PART}.upk", layout, UNITS, up, scene / "fires.json")
    tool("upk.py", final, models / "models.json", breaks / "models.json")


def blocks(layout, out):
    text, save = B / f"{NAME}.t3d", B / "geo" / "blocks" / f"{NAME}.udk"
    tool("make_t3d.py", layout, UNITS, out=text)
    save.parent.mkdir(parents=True, exist_ok=True)
    window([f"MAP IMPORT FILE={win(text)}", "MAP REBUILD ALLVISIBLE", "BUILDPATHS"], save)
    cook(save, out / f"{NAME}.upk")
    tool("upk.py", out / f"{NAME}.upk")


def main(argv):
    light = 0
    if "--light" in argv:
        at = argv.index("--light")
        light, argv = argv[at + 1], argv[:at] + argv[at + 2:]
    if len(argv) not in (1, 2) or str(light) not in ("0", "1", "2", "3"):
        print(__doc__, file=sys.stderr)
        return 2
    if not (BIN / "UDK.exe").exists():
        stop(f"no editor in {UDK}")
    B.mkdir(exist_ok=True)
    if argv == ["setup"]:
        setup()
        return 0
    layout, out = Path(argv[0]).resolve(), Path(argv[1] if len(argv) == 2 else ROOT / "mod").resolve()
    out.mkdir(parents=True, exist_ok=True)
    began = time.time()
    if json.loads(layout.read_text(encoding="utf-8")).get("areas"):
        rooms(layout, out, light)
    else:
        blocks(layout, out)
    print(f"finished after {(time.time() - began) / 60:.0f} minutes: {out / (NAME + '.upk')}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
