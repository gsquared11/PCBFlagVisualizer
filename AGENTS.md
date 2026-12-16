# Changelog and agent attribution

Read this before committing work or opening a pull request. These conventions apply to every coding agent in this repository. Keep the user's Git author and never add an agent as a co-author.

- Start commit subjects, PR titles and the squash title with a lowercase Conventional Commit type. Use an optional scope and `!` for a breaking change. Describe the actual change, for example `fix(viewer): keep the selected day across refreshes`.
- The dashboard adds the Gitmoji from the type. Use `feat` ✨, `fix` 🐛, `chore` 🔧, `docs` 📝, `style` 💄, `refactor` ♻️, `perf` ⚡, `test` ✅, `build` 📦, `ci` 👷 or `revert` ⏪. Leave the emoji out of the subject.
- For agent work, use a branch such as `agent/codex/fix-refresh`. Add an `Agent: Codex` trailer after a blank line in each agent commit, including a squash commit when you control it. Substitute the actual agent name. An originating GitHub Actions job can add an `Agent-Run: https://github.com/OWNER/REPO/actions/runs/123` trailer for this repository. Never put private session links or secrets in metadata.
- Apply exactly one `agent:Name` PR label, for example `gh pr create --label agent:Codex`. Create the matching label if authorized and missing. Otherwise request it from the maintainer. Keep the label through merge so attribution survives squashing in GitHub. Do not attribute unrelated human work to an agent.
- Check the title, label, trailer and test results before requesting review. Follow the owner's publishing and merge instructions. This file grants no permission to publish, merge or deploy.
