# sprint-mgmt

> Markdown-is-the-database sprint + ticket management. Built for Claude-driven projects, works for human-driven ones too.

Lightweight CLI that turns four markdown files (`BACKLOG.md`, `BACKLOG-GROOMED.md`, `CURRENT-SPRINT.md`, `BACKLOG-DELIVERED.md`) into a sprint tracker an AI agent (or you) can interact with. No database, no SaaS, no auth. Just markdown files at the root of your repo.

Why "markdown is the database":

- AI agents can read + edit markdown directly without an API token.
- Git history gives you full audit trail of every ticket move.
- Reviewable in PRs.
- No external service to keep running.
- Survives company / tool / language migrations.

---

## Install

You don't need to clone this repo — pick whichever install path fits your project:

### Option A — Clone + symlink (zero npm install, dev-friendly)

If you've cloned this repo to `~/Developer/sprint-mgmt`:

```bash
# Make the bin executable
chmod +x ~/Developer/sprint-mgmt/bin/sprint-mgmt

# Add a symlink to your PATH (works on macOS / Linux)
ln -s ~/Developer/sprint-mgmt/bin/sprint-mgmt /usr/local/bin/sprint-mgmt

# Verify
sprint-mgmt --help
```

Now `sprint-mgmt` is on your PATH everywhere. In any project that has the 4 default markdown files at its root, just run `sprint-mgmt sprint status` and it Just Works (see "Resolution" below).

### Option B — Per-project install (when this lands on npm)

```bash
cd my-project
npm i -D sprint-mgmt
npx sprint-mgmt sprint status
```

Or once-globally:

```bash
npm i -g sprint-mgmt
sprint-mgmt sprint status
```

> The npm publish is pending — see [extraction status](#extraction-status) below.

### Option C — Vendor a copy (no PATH change)

```bash
cp -r ~/Developer/sprint-mgmt/{cli.mjs,lib,commands,bin,.sprint-mgmt.config.example.json} my-project/scripts/sprint-mgmt/
cd my-project
node scripts/sprint-mgmt/cli.mjs sprint status
```

Drift-prone — only do this for short-lived projects.

---

## First-time setup in a new project

The CLI expects four markdown files at your project root. Bootstrap them with a one-liner:

```bash
cd my-project

# Minimum viable bootstrap — 4 empty files at the root
for f in BACKLOG.md BACKLOG-GROOMED.md CURRENT-SPRINT.md BACKLOG-DELIVERED.md; do
  [ -e "$f" ] || cat > "$f" <<EOF
# ${f%.md}

EOF
done

# Optional: pin a config file so the resolver finds your project root deterministically
cat > .sprint-mgmt.config.json <<'EOF'
{}
EOF

# Smoke
sprint-mgmt sprint status
```

For a structured starting point with proper sections, copy the templates from this repo's own usage in `co-parent-test/BACKLOG.md` etc. (See [examples](#examples) below.)

---

## Resolution (where does the CLI look for the 4 files?)

Resolved at every invocation, first match wins:

1. **`SPRINT_MGMT_PROJECT_ROOT` env var** — if set, use this absolute path.
2. **`.sprint-mgmt.config.json` walking up from `process.cwd()`** — if found, the config file's dir is the project root (or `projectRoot` key overrides).
3. **`process.cwd()` if it contains at least one default file** — `BACKLOG.md` / `BACKLOG-GROOMED.md` / `CURRENT-SPRINT.md` / `BACKLOG-DELIVERED.md`.
4. **Legacy fallback** — 3-levels-up from `lib/constants.mjs`. Only matters if the tool is installed at `<project>/scripts/sprint-mgmt/`.

In practice: run `sprint-mgmt …` from any project's root directory and the CLI finds the 4 files. No config needed.

---

## Config file

`.sprint-mgmt.config.json` at your project root. All keys optional.

```json
{
  "projectRoot": ".",
  "files": {
    "backlog":   "BACKLOG.md",
    "groomed":   "BACKLOG-GROOMED.md",
    "current":   "CURRENT-SPRINT.md",
    "delivered": "BACKLOG-DELIVERED.md"
  }
}
```

Use cases:

- **Different filenames** — your project uses `docs/PLANNING.md` instead of `BACKLOG.md`? Override under `files`.
- **Nested project root** — your config sits at the monorepo root but the sprint files are in a subdir? Set `projectRoot` to that subdir.
- **CI / scripted runs** — set `SPRINT_MGMT_PROJECT_ROOT=/abs/path` in CI to avoid cwd ambiguity.

See `.sprint-mgmt.config.example.json` for the full annotated example.

---

## Commands

```bash
sprint-mgmt sprint status              # Current sprint summary
sprint-mgmt sprint start <N>           # Promote groomed sprint N to current
sprint-mgmt sprint close               # Finalize current sprint → delivered
sprint-mgmt ticket list [scope]        # List tickets (backlog|groomed|current|delivered|all)
sprint-mgmt ticket show <ID>           # Show ticket details across all files
sprint-mgmt ticket create <ID> <title> # Add ticket to BACKLOG.md
sprint-mgmt ticket done <ID>           # Mark ticket complete in CURRENT-SPRINT.md
sprint-mgmt ticket move <ID> <target>  # Move ticket between files
sprint-mgmt retro scaffold <ID>        # Generate retro template
```

Flags:

```
--section=<name>    Section for ticket create (e.g. "Development Tools")
--priority=<P0-P3>  Priority for ticket create
--hours=<N>         Estimated hours for ticket create
--actual=<Nh>       Actual hours for ticket done
--sprint=<N>        Sprint number for retro scaffold
```

---

## Examples

### Daily flow

```bash
cd ~/Developer/my-project
sprint-mgmt sprint status                              # See where you are
sprint-mgmt ticket create BUG-042 "Login redirect loop" --priority=P1 --hours=3 --section="Bugs"
# … do the work …
sprint-mgmt ticket move BUG-042 current                # Promote into current sprint
# … merge PR, ship, verify live …
sprint-mgmt ticket done BUG-042 --actual=2.5h
sprint-mgmt sprint status                              # Updated metrics
```

### End-of-sprint

```bash
sprint-mgmt sprint close                               # Archive sprint into delivered
sprint-mgmt sprint start 17                            # Promote next groomed sprint
```

### Cross-project — multiple Claude projects on the same machine

```bash
# Project A
cd ~/Developer/serona && sprint-mgmt sprint status

# Project B (totally unrelated)
cd ~/Developer/another-project && sprint-mgmt sprint status

# Same CLI binary, two projects, no config needed in either (as long as
# the 4 default-named markdown files exist at each project root).
```

---

## Testing

```bash
node --test __tests__/
```

3 tests covering the 3-tier resolver. Add more under `__tests__/` as you change parser/writer behavior.

---

## Extraction status

This codebase was extracted from `aleite-git/serona`'s in-repo `scripts/sprint-mgmt/` on 2026-05-21 as part of SPIKE-004. The original lives there as a backwards-compatible copy.

Not yet done (intentional — separate implementation tickets):

- [ ] `git init` + push to `aleite-git/sprint-mgmt` public GitHub repo
- [ ] `npm publish` to the npm registry (under the `sprint-mgmt` name or `@aleite-tooling/sprint-mgmt` scope)
- [ ] Migrate `serona`'s in-repo copy to consume the npm package instead of vendoring
- [ ] Migrate `FE-Co-parent`'s drifting copy to consume the npm package
- [ ] Claude skill manifest under `~/.claude/skills/sprint-mgmt/` for one-time install across all Claude projects

See `co-parent-test/specs/SPIKE-004.md` + `specs/SPIKE-004-recommendation.md` in the originating repo for the full plan.

---

## License

MIT — see `LICENSE`.
