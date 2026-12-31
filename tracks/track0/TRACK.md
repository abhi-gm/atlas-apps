# Track 0 in atlas-apps: the shared pieces

| | |
|---|---|
| Branch | `feature/track0` in `atlas-apps` |
| Depends on | nothing |
| Unblocks | Tracks B (chat page) and E (Pi satellite) |
| Status | **Finished.** Nothing to build here. Check it and merge it |

## What's in it

| Piece | File |
|---|---|
| The API contract, copied from atlas-server | `docs/api-contract.md` |
| The fake Atlas server, copied from atlas-server | `mock/atlas_mock.py` |
| Keeps those two in step with atlas-server | `tools/sync-contract.sh` |
| Who may edit what | `tracks/ownership.ini`, `tools/check_ownership.py` |
| Automatic tests on GitHub | `.github/workflows/ci.yml` |
| How to work on several tracks | `docs/parallel-tracks.md` |

## Why copies

B and E need the contract and the fake server without cloning the other repo, and a git submodule causes more trouble than it saves. So atlas-server owns them, and this repo has copies.

When the contract changes: merge the change in atlas-server, run `tools/sync-contract.sh` here, and open a small pull request. `tools/sync-contract.sh --check` says whether you're up to date. Never edit the copies.

## Check

```bash
tracks/track0/check.sh
```

It starts the fake server, asks for its health and status, tries a chat, checks that a wrong token is refused, and checks that only Track 0's files changed.
