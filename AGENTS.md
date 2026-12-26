# Project AI Development Rules (`D:\giri\finall`)

This directory is the active application inside the `D:\giri` workspace. These rules mirror `D:\giri\AGENTS.md` so every model/agent follows the same workflow even when OpenCode is opened directly in `D:\giri\finall`. Full tooling and details live at the workspace root; when working here, prefer opening OpenCode at `D:\giri`.

## Project layout and safety

- `backend/` — Express/Prisma API on port 4000. Health check: `http://localhost:4000/health`.
- `frontend/` — Next.js app on port 3000. Check: `http://localhost:3000` (HTTP 200).
- Keep both servers working; verify health after changes that could affect them.
- **Never read, print, copy or commit `.env` contents or any API keys, tokens, passwords or cookies.** Do not edit `backend/.env` or `frontend/.env` unless the task explicitly requires it.
- Preserve existing uncommitted work; do not revert or overwrite unrelated changes.
- `D:\giri\billall` is inactive — do not modify unless explicitly asked.

## Installed toolchain (shared from `D:\giri`, applies to all models in OpenCode V2)

| Tool | Location / usage | Purpose |
|---|---|---|
| **Superpowers v7.1.0** | Local plugin `./.opencode/superpowers` in `D:\giri\opencode.json`; skills via `skill` tool | Process spine: brainstorm → plan → execute → test → review |
| **agent-skills** (26) | `D:\giri\.opencode\skills\` via `skill` tool | Engineering practices across the lifecycle |
| **Context7** | `context7` MCP server (from `D:\giri\opencode.json`) and `ctx7.cmd` CLI; skills `find-docs`, `context7-mcp`, `context7-cli` | Current library/API documentation |
| **OpenSpec 2.4.2** | `D:\giri\openspec\config.yaml`; skills `openspec*` in `D:\giri\.agents\skills\` | Spec workflow for **existing** codebases |
| **Spec Kit 1.5.1** | `D:\giri\.specify\`; `/speckit.*` commands in `D:\giri\.opencode\commands\`; run scripts with `D:\giri\.venv\Scripts\python.exe` | Formal spec-first workflow for **new/greenfield** work |
| **claude-mem 17.20.4** | Global OpenCode plugin `~/.config/opencode/plugins/claude-mem.js`; MCP server `claude-mem`; worker `127.0.0.1:37715` | Cross-session memory and work state |

## Non-negotiable workflow

1. **Invoke skills before acting.** Check for an applicable skill and call OpenCode's `skill` tool (`skill({ id: "<skill-id>" })`). If there is even a ~1% chance one applies, invoke it. Superpowers process skills come first, then domain skills. Do not just read `SKILL.md`.
2. **Context7 before library/API work.** Before writing code using a library/framework/SDK/CLI or stating facts about its API/options/defaults/versions, query Context7 (MCP via Code Mode/`execute`, or `ctx7.cmd`). Skip only for APIs already present in the code being edited, general language syntax/concepts, standard shell utilities, or docs already pasted in the conversation. If Context7 has no match/errors, say what could not be checked and continue with labeled sources.
3. **Use the right spec tool.** Existing codebase (`finall`): OpenSpec — `openspec-explore` / `openspec-propose` → `openspec-apply-change` → `openspec-sync-specs` / `openspec-archive-change`; revise with `openspec-update-change`. New/greenfield or formal multi-phase work: `spec-driven-development` + Spec Kit `/speckit.*`. Keep specs proportional — a typo fix needs no spec, a behavior change does.
4. **Use claude-mem when available.** Search memory first for prior decisions/corrections (`claude_mem_search` → `claude_mem_timeline` → `claude_mem_get_observations` via `execute`/`tools["claude-mem"]`), keep queries free of secrets, and continue with files/web if memory is unavailable or has no hits. Observation generation requires a working observer provider; if `npx.cmd claude-mem doctor` reports the provider/CLI is unavailable, report the exact remediation rather than claiming memory capture works. Do not silently switch providers or use paid services.
5. **Verify before claiming completion.** Run the relevant tests, typecheck, build or browser check and read the output. State exactly what was run and what passed; report anything not verified. Use `verification-before-completion` before final success claims, commits or PRs.

## Process mapping

| Situation | First skill(s) | Then |
|---|---|---|
| Feature, component, behavior change, plan, new project | `brainstorming` | `writing-plans` → `executing-plans` or `subagent-driven-development` → `incremental-implementation` → `test-driven-development` → `verification-before-completion` → `requesting-code-review` → `finishing-a-development-branch` |
| Bug, test failure, broken build, unexpected behavior | `systematic-debugging` | `debugging-and-error-recovery` / `test-driven-development`; write a failing test before fixing |
| Independent parallel tasks | `dispatching-parallel-agents` or `subagent-driven-development` | Review/integrate results |
| Existing codebase change / idea refinement | `openspec-explore` / `openspec-propose` | `openspec-apply-change` → sync/archive |
| Greenfield / formal spec build | `spec-driven-development` + Spec Kit `/speckit.*` | `speckit.analyze` / `speckit.checklist`, tests, verification |
| Frontend/UI work | `frontend-ui-engineering` | `accessibility-engineering`; verify in a real browser |
| Code review | `requesting-code-review` / `code-review-and-quality` | `receiving-code-review` before implementing feedback |
| Security, untrusted input, auth, secrets, deps | `security-and-hardening` | Tests for the security behavior |
| Performance / refactor / docs / migrations / git / CI-CD | `performance-optimization` / `code-simplification` / `documentation-and-adrs` / `deprecation-and-migration` / `git-workflow-and-versioning` / `ci-cd-and-automation` | Measure, test before/after, keep docs in sync |
| Unsure of requirements | `interview-me` / `idea-refine` | Do not silently fill gaps |
| Quality contract / context setup degrading | `constraint-driven-development` / `context-engineering` | — |

Canonical TDD skill is superpowers' `test-driven-development`; use `agent-skills-test-driven-development` only when that variant is specifically wanted.

## Windows command notes

- Shell is Windows PowerShell 5.1; npm shims are blocked by execution policy → use `npm.cmd`, `npx.cmd`, `openspec.cmd`, `ctx7.cmd`.
- `python` on PATH is a WindowsApps stub → use `D:\giri\.venv\Scripts\python.exe` for Spec Kit scripts (Spec Kit is configured for `py` scripts).
- `opencode` resolves to the desktop CLI via `C:\Users\Girish\.local\bin\opencode.cmd`.
- Tools/skills are installed once at the workspace level for every model; do not re-install or duplicate them per model.
