# Working on several tracks at once

The full picture, with the order of all tracks, is in `atlas-server/docs/parallel-tracks.md`. This is the part for this repo.

| Track | What it delivers | Can start |
|---|---|---|
| 0 | Contract, fake server, CI | finished, merge it first |
| B | The chat page in `ui/` | after 0 merges |
| E | The Pi satellite in `satellite/` | after 0 merges |

B and E never wait for the real server or for each other. Both build against `python3 mock/atlas_mock.py` (address `http://127.0.0.1:8099`, token `mock-token`).

## One folder per track

Two VS Code windows on the same clone fight over which branch is checked out. `atlas-server/tools/open-tracks.sh B E` makes one folder per track and opens each in its own window. By hand:

```bash
git fetch origin
git worktree add ../atlas-tracks/trackB feature/trackB
git worktree add ../atlas-tracks/trackE feature/trackE
```

## In each window

1. `git pull && git merge origin/main`
2. Open `tracks/<track>/TRACK.md` and paste its prompt into Claude Code.
3. Work until `tracks/<track>/check.sh` prints `DONE`.
4. Push, mark the pull request ready, merge.

Stay in your track's files. `tracks/ownership.ini` lists them, and CI checks it.
