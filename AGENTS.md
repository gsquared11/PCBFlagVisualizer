# Repository instructions

These rules apply to every coding agent. Keep them identical across registered repositories. Put project details in `SERVICE.md` and link to the relevant setup, design and operations guides.

## Start with the checkout

- Read `SERVICE.md`, the README and any relevant design or maintenance guide. For a new service, follow the infrastructure repository’s `docs/new-service.md`. Use the service catalog to check ownership and dependencies.
- Inspect the branch, status, worktrees and upstream. Fetch before starting new work. A fetch updates remote references only. Fast-forward a clean, idle default branch when appropriate. Preserve local edits and commits. Use separate branches and worktrees for concurrent tasks.
- Verify behavior against code, configuration and tests. Prefer measured data to estimates. Keep recurring costs low and obtain approval for new costs or broader access.

## Make and verify the change

- Prefer maintained libraries and platform APIs. Configure them safely. Explain new shipped dependencies or why custom code is needed in the PR.
- Run the relevant checks in each affected repository. For UI changes, inspect the affected views and dialogs locally before and after the change. Use representative sample data and check the sizes, themes and accessibility requirements in the design guide.
- Update affected docs, API contracts, examples and setup instructions with the change. Describe current behavior. Remove superseded steps and completed task logs. Keep active recovery procedures, safety limits and required credits. Use Git for change history.
- Keep `openapi.json` (OpenAPI 3.1) at the repository root in sync with the implementation. Update it in the same PR as changes to routes, methods, access rules, request or response schemas, schedules or other entry points. Regenerate it when a generator exists and run the contract checks. In public repositories, document only public operations.
- Write public READMEs for first-time visitors. Explain purpose, local setup, usage and limitations. Review text, examples, screenshots, assets and metadata for private data. Keep credentials, private links, internal identifiers, infrastructure details and production procedures out of public material.

## Commits and pull requests

- Keep the user’s Git author. Never add an agent co-author, `Agent:` or `Agent-Run:` trailer, private session link or secret. Keep agent attribution in the PR label only.
- Use a branch such as `agent/codex/fix-refresh`. Start commits, PR titles and squash titles with a lowercase type, a short lowercase scope and a summary, for example `fix(viewer): keep the selected day`. Use `feat(api)!: change the response` for a breaking change.
- The changelog assigns icons automatically. Use `feat` ✨, `fix` 🐛, `chore` 🔧, `docs` 📝, `style` 💄, `refactor` ♻️, `perf` ⚡, `test` ✅, `build` 📦, `ci` 👷 or `revert` ⏪. Leave icons out of the subject.
- Follow the owner’s instructions for publishing, merging and deploying. These rules grant no authorization. When publishing, open or update a PR against `main`. Apply exactly one `agent:Name` label for agent work, for example `agent:Codex`. Create it only when authorized. Otherwise ask the maintainer. Retain it through merge. Exclude unrelated human work.
- Check the title, label, diff and test results before review. Wait for required checks on the current revision before merging. Report failed or skipped checks, open decisions and remaining approvals.

## End-of-session cleanup

1. Before ending every session, check each repository you touched and any scratch locations on every machine you used. Check for active users, other worktrees, unmerged commits and modified, untracked or ignored files.
2. Preserve user changes, other agents’ work, unmerged work, deliverables, shared caches, credentials, backups and infrastructure state. Keep anything you are unsure about. Never use blanket clean or reset commands.
3. Stop temporary servers you started. Remove your disposable files, scratch folders, clones, builds, test data, logs, screenshots, task caches and redundant patches. Use `git worktree remove` without force for clean temporary worktrees.
4. Verify merged files, including after a squash. Remove your temporary local branches only when unused and their work is merged or confirmed disposable. Delete remote branches only with authorization and only when no open PR or active work depends on them.
5. Recheck Git status, branches and worktrees. Report what you removed, what remains and why, including cleanup pending elsewhere.
