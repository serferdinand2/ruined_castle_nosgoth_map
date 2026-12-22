#!/usr/bin/env python3
"""A safe summary of the game's log from the last session.

    python3 tools/check_log.py [Launch.log]
    python3 tools/check_log.py --find <regular expression> [Launch.log]

Prints the maps that loaded, whether the game was open for others to join,
which maps were joined on someone else's computer, and the lines that report
trouble. With --find it prints the lines that match instead. The raw log holds personal details: Steam ID and name, login ticket,
network addresses, and the Mac's user and computer names. None of them are
printed, so read the log through this tool and not directly.
"""
import getpass
import ipaddress
import re
import socket
import subprocess
import sys
from pathlib import Path

NOSGOTH = Path.home() / "Games" / "Nosgoth" / "prefix" / "drive_c"
LOGS = "users/*/Documents/My Games/Nosgoth/BCMPGame/Logs/Launch.log"
LOGIN_USERS = NOSGOTH / "Program Files (x86)/Steam/config/loginusers.vdf"

LOAD_MAP = re.compile(r"LoadMap: (\S+)")
# The game writes the second form: net mode 1 is a dedicated server, 2 a listen server.
LISTENING = re.compile(r"TcpNetDriver listening on port|NetMode is now [12]\b")
PROBLEM = re.compile(r"failed|mismatch|critical|can't find", re.I)
SCRAMBLED = re.compile(r"^\[[\d.]+\] \*:")  # lines the game encrypts
STAMP = re.compile(r"^\[[\d.]+\] ")
# A name runs to the end of its option or folder, so it may contain spaces.
NAME_IN_TEXT = re.compile(r"[?&]Name=([^?&\n]+)|\busers[\\/]+([^\\/\n\"']+)", re.I)
# Folder names every Windows has, and the name the game gives a player who isn't signed in.
NOT_A_NAME = {"public", "default", "all users", "default user", "player"}
HOST_IN_TEXT = re.compile(r"(?:LoadMap|Browse): ([^/?\s]+)/", re.I)
STEAM_ID = r"\b7656119\d{10}\b"
STEAM_ID_BASE = 76561197960265728
ADDRESS = r"\b\d{1,3}(?:\.\d{1,3}){3}\b"
IPV6_LIKE = r"(?<![\w:.])[0-9a-f:.]*:[0-9a-f:.]*(?![\w:])"
HOST_AND_PORT = (r"\b(?![\w.-]*\.(?:cpp|h|c|inl|uc|cs|ini|upk|udk|log|exe|dll|txt|sav):)"
                 r"[a-z0-9-]+(?:\.[a-z0-9-]+)+(:\d{2,5})\b")
LONGEST_LINE = 300
MOST_PROBLEMS = 40
MOST_FOUND = 60


def _is_ipv6(text):
    try:
        ipaddress.IPv6Address(text)
    except ValueError:
        return False
    return True


def _hide_ipv6(match):
    """Replace the address in a candidate, keeping any punctuation or port after it."""
    token = match.group(0)
    core = token.rstrip(".:")
    # "fe80::" is an address too, so try every ending from the whole token down to the core.
    for end in range(len(token), len(core) - 1, -1):
        if _is_ipv6(token[:end]):
            return "[address]" + token[end:]
    head, colon, port = core.rpartition(":")
    if colon and port.isdigit() and _is_ipv6(head):
        return "[address]:" + port + token[len(core):]
    return token


RULES = [(re.compile(pattern, re.I), put) for pattern, put in (
    (r"(eims=)\S+", r"\1[removed]"),
    (r"(ticket[\"']?[:=] ?[\"']?|token[\"']?[:=] ?[\"']?|password[\"']?[:=] ?[\"']?"
     r"|authorization: ?)[A-Za-z0-9+/=._-]{16,}", r"\1[removed]"),
    (STEAM_ID, "[SteamID]"),
    (r"\[\d:\d{4,}\]", "[SteamID]"),
    (r"0x0110000[0-9a-f]{9}\b", "[SteamID]"),
    (r"\[?U:1:\d+\]?", "[SteamID]"),
    (r"[\w.+-]+@[\w-]+\.[\w.]+", "[email]"),
    (r"((?:region|country)[\"']?\s*[:=]\s*[\"']?)\w+", r"\1[region]"),
    (r"\b[0-9a-f]{40,}\b", "[long code]"),
    (r"(?<![\w/+])[A-Za-z0-9+/]{60,}={0,2}", "[long code]"),
    (IPV6_LIKE, _hide_ipv6),
    # Anything else with several groups of hex digits: a cut-off address, a network card.
    (r"\b(?:[0-9a-f]{1,4}:){3,7}[0-9a-f:]{1,30}\b", "[address]"),
    (ADDRESS, "[address]"),
    (HOST_AND_PORT, r"[address]\1"),
)]


def _hide(values, put, whole_words=False):
    """Rules that replace each value, longest first. Short ones only as whole words,
    or they'd eat half the log."""
    rules = []
    for value in sorted({v.strip() for v in values if v and v.strip()}, key=len, reverse=True):
        pattern = re.escape(value)
        if whole_words or len(value) <= 3:
            pattern = r"(?<![^\W_])%s(?![^\W_])" % pattern
        rules.append((re.compile(pattern, re.I), put))
    return rules


def rules_for(text, names=()):
    """Every replacement to make in this log: the fixed rules, the names and hosts the
    log itself gives away, and the names passed in."""
    text = text.replace("\r", "").replace("\0", "")
    full, words = set(names), set()
    for option, folder in NAME_IN_TEXT.findall(text):
        value = (option or folder).strip()
        full.add(value)
        words.update(w for w in value.split() if re.search(r"\w", w))
    full = {n for n in full if n.lower() not in NOT_A_NAME}
    words = {w for w in words if w.lower() not in NOT_A_NAME}
    hosts = {re.sub(r":\d+$", "", host) for host in HOST_IN_TEXT.findall(text)}
    # The same Steam ID is also written as a shorter account number.
    accounts = {str(int(steam_id) - STEAM_ID_BASE) for steam_id in re.findall(STEAM_ID, text)}
    return (_hide(hosts, "[address]") + RULES + _hide(accounts, "[SteamID]", whole_words=True)
            + _hide(full, "[name]") + _hide(words - full, "[name]", whole_words=True))


def _clean(text, rules):
    for pattern, put in rules:
        text = pattern.sub(put, text)
    return text


def leaks(text, rules):
    """True if text still holds something the rules would remove."""
    return _clean(text, rules) != text


def summarize(text, names=()):
    """What happened in one session, without personal details.

    names: more names to remove, beside the ones the log itself gives away.
    Returns maps (in the order they loaded), joins (the ones that were on
    someone else's computer), listening, and problems.
    """
    text = text.replace("\r", "").replace("\0", "")
    rules = rules_for(text, names)
    maps, joins, listening, problems, counts = [], [], False, [], {}
    for line in text.split("\n"):
        if SCRAMBLED.match(line):
            continue
        loaded = LOAD_MAP.search(line)
        if loaded:
            address, _, name = loaded.group(1).split("?")[0].rpartition("/")
            name = _clean(name, rules) if re.fullmatch(r"[\w-]+", name) else "[odd name]"
            maps.append(name)
            if address:
                joins.append(name)
        if LISTENING.search(line):
            listening = True
        if PROBLEM.search(line):
            line = _clean(line, rules)[:LONGEST_LINE]
            key = STAMP.sub("", line)
            if key not in counts:
                problems.append(line)
            counts[key] = counts.get(key, 0) + 1
    problems = [p if counts[STAMP.sub("", p)] == 1 else f"{p} ({counts[STAMP.sub('', p)]} times)"
                for p in problems]
    return {"maps": maps, "joins": joins, "listening": listening, "problems": problems}


def find(text, pattern, names=(), most=MOST_FOUND):
    """The lines of a log that match a regular expression, without personal details."""
    text = text.replace("\r", "").replace("\0", "")
    rules = rules_for(text, names)
    wanted = re.compile(pattern, re.I)
    lines = [_clean(line, rules)[:LONGEST_LINE] for line in text.split("\n")
             if wanted.search(line) and not SCRAMBLED.match(line)]
    if len(lines) > most:
        lines = lines[:most] + [f"... and {len(lines) - most} more"]
    return lines


def render(summary):
    problems = summary["problems"]
    lines = ["maps: " + (", ".join(summary["maps"]) or "none"),
             "listening: " + ("yes" if summary["listening"] else "no"),
             "joins: " + (", ".join(summary["joins"]) or "none"),
             f"problems: {len(problems)}"]
    lines += ["  " + p for p in problems[:MOST_PROBLEMS]]
    if len(problems) > MOST_PROBLEMS:
        lines.append(f"  ... and {len(problems) - MOST_PROBLEMS} more")
    return "\n".join(lines) + "\n"


def local_names():
    """Names on this Mac that must not be printed: user, computer, Steam account."""
    host = socket.gethostname()
    names = {getpass.getuser(), Path.home().name, host, host.split(".")[0]}
    for command in (["scutil", "--get", "ComputerName"], ["scutil", "--get", "LocalHostName"],
                    ["id", "-F"]):
        try:
            names.add(subprocess.run(command, capture_output=True, text=True, timeout=5).stdout.strip())
        except (OSError, subprocess.SubprocessError):
            pass
    if LOGIN_USERS.is_file():
        names |= set(re.findall(r'"(?:AccountName|PersonaName)"\s+"([^"]+)"',
                                LOGIN_USERS.read_text(errors="replace")))
    names |= {n[:15] for n in names}  # Windows cuts the computer name to 15 characters
    names |= {part for n in names for part in re.split(r"[ ._-]+", n) if len(part) >= 4}
    return {n for n in names if n}


def read_log(path):
    raw = Path(path).read_bytes()
    if raw[:2] in (b"\xff\xfe", b"\xfe\xff"):
        return raw.decode("utf-16", errors="replace")
    return raw.decode("utf-8", errors="replace")


def newest_log():
    logs = sorted(NOSGOTH.glob(LOGS), key=lambda p: p.stat().st_mtime)
    return logs[-1] if logs else None


def main(argv):
    usage = "usage: check_log.py [--find <regular expression>] [Launch.log]"
    args, pattern = argv[1:], None
    if args[:1] == ["--find"]:
        if len(args) < 2:
            print(usage, file=sys.stderr)
            return 2
        pattern, args = args[1], args[2:]
        try:
            re.compile(pattern)
        except re.error as e:
            print(f"check_log: that isn't a valid search: {e}", file=sys.stderr)
            return 2
    if len(args) > 1:
        print(usage, file=sys.stderr)
        return 2
    path = args[0] if args else newest_log()
    try:
        if path is None:
            raise FileNotFoundError("the game hasn't written a Launch.log yet")
        text = read_log(path)
    except OSError as e:
        print(f"check_log: can't read the log: {e.strerror or e}", file=sys.stderr)
        return 1
    names = local_names()
    if pattern is None:
        summary = summarize(text, names)
        found = "\n".join(summary["maps"] + summary["joins"] + summary["problems"])
        out = render(summary)
    else:
        found = "\n".join(find(text, pattern, names))
        out = found + "\n" if found else ""
    # Nothing personal should be left by now. If something is, print nothing.
    if leaks(found, rules_for(text, names)):
        print("check_log: not shown, the result would still contain personal details",
              file=sys.stderr)
        return 1
    sys.stdout.write(out)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
