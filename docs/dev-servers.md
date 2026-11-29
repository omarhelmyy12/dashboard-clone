# Dev servers — and the stale-tree trap

The app needs **two** processes: the API (`:5000`) and a Vite client. They are launched from
`.claude/launch.json`, which is **not tracked** (`.gitignore` ignores all of `.claude/`, and the file
holds machine-specific worktree paths). Copy the template below into your own
`.claude/launch.json`.

## ⚠ The trap: a launch config runs a DIRECTORY, not a branch

`cwd` points at a working tree. Whatever that tree currently has checked out is what runs — a config
cannot pin a branch. This has already produced a false verification once:

> A role-permissions check was run against `api-5000`, whose `cwd` is the main checkout. That checkout
> happened to be parked on a stale detached commit with **no `DATA_DIR` routing and no CFG-1 role
> migration**. The dashboard therefore reported "Manager cannot see Lost Clients" — a wrong-tree
> artifact, not a real bug. The migration was present and working on the branch under test.

**Rule: run the API and the client from the SAME tree.** Mixing a worktree client with a
main-checkout API silently tests two different commits. Before trusting any backend-dependent result,
confirm the API's tree:

```bash
git -C "<the cwd from the config you started>" log --oneline -1
```

If you are verifying backend behaviour, also confirm the code is actually present rather than
assuming — e.g. `grep -c DATA_DIR server/index.js`.

## Template

Two self-consistent pairs. Start one pair, never one from each.

```json
{
  "version": "0.0.1",
  "configurations": [
    {
      "name": "kozman-test-erp",
      "runtimeExecutable": "npm",
      "runtimeArgs": ["run", "dev"],
      "port": 5174,
      "cwd": "Kozman dashboard1/Kozman dashboard"
    },
    {
      "name": "api-5000",
      "runtimeExecutable": "node",
      "runtimeArgs": ["server/index.js"],
      "port": 5000,
      "cwd": "Kozman dashboard1/Kozman dashboard"
    }
  ]
}
```

To verify work that lives in a git worktree, add a **matching pair** pointed at that worktree (adjust
the path to your worktree) and start both — never the worktree client with the main-checkout API:

```json
{
  "name": "worktree-api-5000",
  "runtimeExecutable": "node",
  "runtimeArgs": ["server/index.js"],
  "port": 5000,
  "cwd": "Kozman dashboard1/Kozman dashboard/.claude/worktrees/<your-worktree>"
},
{
  "name": "worktree-5175",
  "runtimeExecutable": "npx",
  "runtimeArgs": ["vite", "--port", "5175", "--strictPort"],
  "port": 5175,
  "cwd": "Kozman dashboard1/Kozman dashboard/.claude/worktrees/<your-worktree>"
}
```

Only one API can hold `:5000`, so stop the other pair's API before starting this one.

## Runtime data

The API reads and writes `DATA_DIR` (`process.env.DATA_DIR`, else `<tmp>/kozman-data`) — not the
tracked `server/data/`, which is only a seed source (seeding is gated behind `SEED_DATA_DIR=1`).
Role migrations are recorded in `DATA_DIR/role-migrations.json` and run exactly once per store, so a
store created before a migration landed is forward-filled on the next start by the correct tree.
