---
name: self-review-diff
description: Adversarially audit staged, unstaged, and untracked changes before a commit or PR, and fix clear low-risk issues. Use for local diff reviews, quality audits, or another pass over changes.
argument-hint: "[optional focus area]"
effort: high
---

Fix clear low-risk findings unless the user requests an audit without edits. Ask before higher-risk changes or new commits.

## Inspect

Read applicable `AGENTS.md` guidance that is not already in context, and inspect:

```bash
git status --short
git branch --show-current
git diff HEAD
git ls-files --others --exclude-standard
```

`git diff HEAD` shows staged and unstaged changes together; before the first commit, use `git diff` and `git diff --staged` instead. Only when a file has both staged and unstaged changes, also run `git diff --staged` and check the final file contents for interactions. Read untracked files directly. Preserve unrelated edits and staging intent.

Review all local changes unless the user limits scope; prioritize any requested focus. Read surrounding code/tests and trace affected consumers.

Establish the review baseline. If the requested feature is already committed, inspect its owning commit or branch diff; a clean working tree does not constitute a review. Keep review notes in the response or scratch space, not product documentation.

## Audit and Fix

Review as an adversary, not the author. Assume the change is broken until you fail to break it. Distrust commit messages, comments, names, passing tests, and your own memory of intent; judge what the code actually does. For each changed unit, try to construct inputs, states, or orderings that its real callers, users, or environment can produce and that make it fail.

Check:

- Correctness, edge cases, concurrency, error handling, and regressions.
- Security, privacy, compatibility, and rollout safety.
- Performance, stale code, duplication, readability, and oversized files.
- Relevant test coverage, excessive (unnecessary) test coverage, lint, and documentation of non-obvious invariants.
- UI accessibility: labels, roles, states, contrast, text scaling, focus, navigation, hit targets, and motion.
- Comments and `AGENTS.md` guidance: a durable rule or pitfall missing from `AGENTS.md`, or text that restates the code or repeats a reason stated elsewhere.

When the change touches stateful, asynchronous, or external integrations, read [`references/contracts.md`](references/contracts.md) and trace those contracts.

Fix only realistic findings: ones a real caller, user, or environment triggers through the code as it ships. A finding is contrived when its trigger needs input no caller sends, a state or ordering the code never reaches, stacked independent failures the change isn't meant to survive, a hypothetical future caller, or misuse that types, validation, or another layer already prevents. If you can't name the realistic path that reaches it, it's contrived. Contrived findings get no fix, guard, test, or comment, however cheap: each adds code to maintain for a failure nobody will see. List each in one line under "Dropped as contrived"; a pass whose only findings are contrived is clean.

For suspected bugs, identify a concrete trigger and observable consequence, then try to refute the finding: confirm a real caller reaches the trigger and nothing upstream guards it. Drop refuted findings rather than padding the report; label findings you can neither confirm nor refute as unverified. Prefer a deterministic reproduction through the actual entry point and consumers; helper-only assertions can miss broken wiring. Control event ordering with existing test seams rather than timing sleeps. After fixing a path, inspect sibling paths and callers affected by its changed semantics.

Automatically fix scoped formatting or typos, small tests using existing helpers, obvious accessibility metadata, proven-unused private code, comments explaining supported invariants, and comments that restate the code.

Ask before changing behavior, contracts, persistence, generated code, rollout logic, UI interactions/layout, snapshots, test expectations/infrastructure, public documentation, or `AGENTS.md`. Also ask before broad refactors/formatters or removing dynamically referenced code. Report deferred findings with files, risks, and recommended fixes.

## Reviewer Subagents

When subagents run a pass, save the diff against the review baseline, plus the paths of untracked files, to a scratch file outside the repo, once per round. After the first round, also save the delta since the previous round's diff (snapshot each round's tree without touching the real index: `GIT_INDEX_FILE=<scratch>/index git add -A`, then the same prefix on `git write-tree`; the delta is `git diff <previous tree> <this tree>`), and have reviewers review the delta and the code it touches, opening the full diff only for context. Give each reviewer that file and [`references/reviewer-brief.md`](references/reviewer-brief.md) by absolute path, plus `references/contracts.md` when it applies. Your own brief adds only the round's focus, what earlier rounds settled, and cautions specific to the project; never repeat the reference's standing rules or tell reviewers to read guidance files. Launch every reviewer at `high` reasoning effort, whatever the session's own setting, in every round. Verify what they report, and drop what's contrived, before fixing it.

## Validate and Repeat

Run the smallest relevant lint, tests, type checks, or snapshots: between rounds, only the suites covering what changed; the full suite once over the final changes, before committing. Reuse passing checks whose scope is unchanged; rerun failed, incomplete, or uncertain checks. Explain skipped checks. Leave fixes uncommitted after failed validation unless requested otherwise.

Match validation evidence to the reviewed contracts. A passing suite or large test count does not establish coverage of an untested ordering or combined failure. Add focused regressions for confirmed behavioral defects within the user's authorized scope; do not multiply test cases for low-impact edits.

Each pass, refresh the status and diff as in Inspect, and run the same diff commands with `--check`. Check untracked text with `git diff --no-index --check -- /dev/null "<file>"`; empty output is clean even with exit `1`. Validate binaries through normal artifact checks.

Require two consecutive clean passes over the final changes. In the second pass, challenge the first pass's assumptions and trace the fixes through their consumers, including alternate failure ordering where relevant; repeating whitespace checks or rereading the same happy path is not another review. A behavioral fix resets the count; a comment, documentation, or test-only edit does not. Stop and report deferred or recurring issues, and after six rounds without two clean passes, stop and ask the user how to proceed rather than starting a seventh.

## Commits

Follow the user's commit preference. Otherwise, after validation, amend the owning commit. Leave fixes uncommitted if none owns them; ask if ownership is ambiguous.

Require explicit direction to commit in detached `HEAD`, rewrite non-tip commits outside a stack, or perform complex rebases. Use `GIT_EDITOR=true` for rebase continuation. Do not push or run `gh stack push`, `submit`, or `sync` unless requested.

In a `gh stack` (`gh stack view --json` succeeds and lists the current branch; exit `2` means none), check out the owning branch, amend, and run `gh stack rebase --upstack` from it. The `gh-stack` skill, when installed, has the commands, exit codes, and conflict recovery; otherwise read `gh stack <command> --help`. Report conflicts you cannot resolve confidently.

Report scope/baseline, fixes, remaining findings, clean-pass count, validation run/reused/skipped, and commit/stack status. Say "No findings in the reviewed scope" when appropriate, and distinguish verified behavior from unexamined paths or residual validation gaps; a clean review is not proof of exhaustive correctness.
