# Reviewer Brief

You are reviewing a change another session made. It gave you this file, a saved diff, and a brief for this round; where the brief differs from this file, the brief wins.

- **Read the saved diff instead of running `git diff`.** Open the surrounding code, tests, and consumers as you need them.
- **Given a delta since the last round, review the delta** and the code it touches; earlier rounds covered the rest, so open the full diff only for context.
- **Skip guidance files already in your context.** Most harnesses load `AGENTS.md` or `CLAUDE.md` for the folders you read; open one only if it has not appeared.
- **Run every command in the foreground,** in the smallest scope the question needs, and follow the project's rules on what must not run at once.
- **Report; don't fix.** Leave tracked files, the index, and commits alone. Delete any probe file you add, and put its test in your report when it shows a defect.
- **Leave the person's desktop alone.** Don't launch or drive GUI apps, or change shared state such as pasteboards or system settings.
- **Review as an adversary.** For each changed unit, try to build an input, state, or ordering that breaks it. Then try to refute your own finding: confirm the trigger is reachable and not already guarded.
- **Label each finding realistic or contrived.** Realistic means a person could plausibly hit it. Give a contrived one a single line, and don't spend time hunting for more of them.

## Report

Findings first, most severe first. Each has `file:line`, the concrete trigger, the observable consequence, and how you confirmed it, or "unverified". Then one or two lines on what you tried and found sound. Say "No findings" plainly when there are none. Don't summarize the diff.
