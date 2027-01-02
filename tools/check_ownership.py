#!/usr/bin/env python3
"""Fails when a feature/track* branch edits a file that another track owns.

python3 tools/check_ownership.py            compares the current branch with origin/main
python3 tools/check_ownership.py trackA     says which track, when the branch name doesn't
TRACK_BASE=origin/feature/hud python3 ...   compares with another branch than origin/main
"""

import configparser
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def git(*args: str) -> str:
    return subprocess.run(
        ["git", *args], cwd=ROOT, check=True, capture_output=True, text=True
    ).stdout.strip()


def matches(path: str, pattern: str) -> bool:
    regex = re.escape(pattern).replace(r"\*\*", ".*").replace(r"\*", "[^/]*")
    return re.fullmatch(regex, path) is not None


def load_owners() -> dict:
    """Track name -> list of patterns. Plain INI, so it also runs on the Python 3.9 in macOS."""
    parser = configparser.ConfigParser(allow_no_value=True, delimiters=("=",), interpolation=None)
    parser.optionxform = str  # keep upper and lower case
    parser.read(ROOT / "tracks" / "ownership.ini", encoding="utf-8")
    return {track: list(parser[track]) for track in parser.sections()}


def strangers(track: str, changed: list[str], ownership: dict) -> list[str]:
    allowed = [*ownership[track], f"tracks/{track}/**", f"tests/{track}/**"]
    return [path for path in changed if not any(matches(path, p) for p in allowed)]


def main() -> int:
    name = sys.argv[1] if len(sys.argv) > 1 else git("branch", "--show-current")
    track = name.removeprefix("feature/")
    ownership = load_owners()
    if track not in ownership:
        print(f"'{name}' isn't a track branch, nothing to check.")
        return 0
    base = os.environ.get("TRACK_BASE", "origin/main")
    committed = git("diff", "--name-only", f"{base}...HEAD").splitlines()
    uncommitted = git("diff", "--name-only", "HEAD").splitlines()
    new = git("ls-files", "--others", "--exclude-standard").splitlines()
    wrong = strangers(track, sorted({*committed, *uncommitted, *new}), ownership)
    if not wrong:
        print(f"{track} only touches its own files.")
        return 0
    print(f"{track} edits files that belong to another track:")
    for path in wrong:
        owners = [t for t in ownership if t != track and not strangers(t, [path], ownership)]
        print(f"  {path}   (owner: {', '.join(owners) or 'nobody yet, add it to ownership.ini'})")
    print("Undo those edits, or make them in a separate small pull request to main.")
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
