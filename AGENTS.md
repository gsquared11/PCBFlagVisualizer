# Changelog and agent attribution

Read this before committing work or opening a pull request. These conventions apply to every coding agent in this repository. Keep the user's Git author and never add an agent as a co-author.

- Start commit subjects, PR titles and the squash title with a lowercase Conventional Commit type. Agents always add a scope in parentheses: write `fix(viewer): ...`, never a bare `fix: ...`. The scope is a short lowercase name for the area changed, such as the app, page or module (`viewer`, `changelog`, `pcb`, `ci`). Add `!` after the scope for a breaking change, as in `feat(api)!: ...`. Describe the actual change, for example `fix(viewer): keep the selected day across refreshes`.
- The dashboard adds the Gitmoji from the type. Use `feat` ✨, `fix` 🐛, `chore` 🔧, `docs` 📝, `style` 💄, `refactor` ♻️, `perf` ⚡, `test` ✅, `build` 📦, `ci` 👷 or `revert` ⏪. Leave the emoji out of the subject.
- For agent work, use a branch such as `agent/codex/fix-refresh`. Never add an `Agent:`, `Agent-Run:` or other attribution trailer to a commit, including a squash commit. Never put private session links or secrets in commits, branch names or PRs.
- Apply exactly one `agent:Name` PR label, for example `gh pr create --label agent:Codex`. Create the matching label if authorized and missing. Otherwise request it from the maintainer. Keep the label through merge so attribution survives squashing in GitHub. Do not attribute unrelated human work to an agent.
- Open a pull request against main and wait for required checks before merging. Keep attribution in the PR label only. Omit agent attribution lines from the PR description.
- Check the title, label and test results before requesting review. Follow the owner's publishing and merge instructions. This file grants no permission to publish, merge or deploy.

# Libraries and APIs

Prefer an established, maintained library, package or platform API to in-house code whenever one fits, such as a Markdown renderer, HTML sanitizer, parser, date or URL handling, or an API client. Configure it safely instead of reimplementing it, for example with raw HTML off and URLs restricted. In the PR, note what it adds to the shipped code. Write your own code only when no maintained option fits, and say why in the PR.

# Public documentation

Write the README for a first-time visitor. Explain what the project does, how to use it and any limits in plain language. Keep setup local. Check docs, API examples, screenshots and metadata for personal data, credentials, private links and infrastructure identifiers. Keep production procedures in private documentation.

## Cleanup after merging

After a merge, clean up your own work on each machine you used. This applies to all agents.

1. Verify that the merged files include your changes, including after a squash. Check for active users, unmerged commits, and uncommitted, untracked or ignored files before deleting anything.
2. Stop temporary servers you started. Remove your disposable clones, build outputs, test data, logs, screenshots, task-specific caches and redundant patches. Use `git worktree remove` without force for clean temporary worktrees, then remove your merged local branches when safe.
3. Preserve shared caches, credentials, infrastructure state, backups, requested deliverables and any unique or uncertain work. Never use blanket clean or reset commands. Delete remote branches only when authorized and unused.
4. Verify Git status, branches and worktrees again. Report what you removed and what remains, including cleanup pending on another machine.
