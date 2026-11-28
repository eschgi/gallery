---
name: pr-description
description: Use when the user asks to write, generate, or update a GitHub pull request description / PR body / PR summary for the current branch (e.g. "make a PR description", "write the PR text", "prepare the pull request"). Produces a description of the branch's net final diff against main only — never a commit-by-commit history and never intermediate work that was later changed or reverted.
---

# Pull Request Description

Generate a GitHub pull request description for the current `feature/XXX`
branch against the base branch (`main` by default, see `CLAUDE.md` → *Git
branch conventions*).

## Core Rule — Net Diff Only

**The description must describe only the net difference between the tip of the
branch and the base branch.** It must not describe how the branch got there.

Concretely:

- Use the three-dot diff `origin/main...HEAD`. It compares the branch tip
  against the merge base, so changes that landed on `main` after the branch
  started (or that came in via a `main` → branch merge) are excluded.
- A file created in an early commit and deleted later **does not exist** for the
  description.
- Code written in one commit and rewritten/reverted in a later commit is
  described **only in its final form**.
- Never write things like "first added X, then refactored to Y", "fixed a bug
  introduced earlier in this branch", "addressed review feedback", or a bullet
  list mirroring the commits.
- `git log` may be read **only** to understand intent (issue numbers, feature
  name). Its contents never become the structure of the description.

If the final diff for a topic is empty, that topic is not mentioned at all.

## Procedure

1. Determine branch and base:

   ```sh
   git rev-parse --abbrev-ref HEAD
   git fetch origin main
   git merge-base origin/main HEAD
   ```

   Base is `origin/main` unless the user names another base. If `origin` is
   unavailable, fall back to local `main`.

2. Collect the net change set (this is the *only* source of truth for content):

   ```sh
   git diff --stat origin/main...HEAD
   git diff --name-status origin/main...HEAD
   git diff origin/main...HEAD
   ```

   For a large diff, read `--name-status` first, group files by area (`core/`,
   `app/`, `ui/`, `packaging/`, `docs/`), then read the full diff per group.
   Read enough of the actual hunks to describe behaviour, not just file names.

3. Read intent context (optional, non-structural):

   ```sh
   git log --oneline origin/main..HEAD
   ```

   Use it only to pick up a feature name or a referenced issue.

4. Verify the claim set: every bullet you write must be traceable to a hunk in
   the net diff. Drop anything you cannot point at.

5. Write the description using the template below and output it as a fenced
   markdown block so the user can copy it. Offer to save it as `pr-body.md` in
   the session's scratchpad if the user wants a file. Do **not** create or push
   the PR unless asked. If the user does ask for the PR to be created, pass the
   body as a file rather than an inline string.

## Template

```markdown
## Summary

<2–4 sentences: what the branch delivers and why, in final-state terms.>

## Changes

- **<Area>** — <what the code now does after this branch.>
- **<Area>** — <…>

## Library database

<Only if the net diff changes the schema of the library or thumbnail database
(`core/`'s migrations). Name the tables and columns added or changed, and say
how an existing library is brought up to date.>

## Settings

<Only if the net diff adds or changes a setting. List each with its default.>

## Screens

<Only if the net diff changes what the app shows: the screens as built, in the
themes the change touches.>

## Testing

<What was run: `cargo test` for the crates touched, `npm test`, `npm run lint`
and `npm run typecheck` in `ui/`, the Windows build in CI. State plainly if
something was not run.>

## Notes

<Optional: breaking changes, follow-ups, deliberate omissions. Omit the section
if empty.>
```

## Style

- Present tense, final state: "Adds …", "The indexer now …" — never "changed X
  to Y then Z".
- Use the repository's vocabulary from `CLAUDE.md`: *item* (a photo or a
  video), *date taken*, *library folder*, *album*.
- Reference code as `path/to/file.rs` and use backticks for type and function
  names.
- Omit every section that has no content — do not emit empty headings.
- No emojis in the body unless the user asks.
- Keep it factual: no speculation about performance or behaviour that the diff
  does not show.
