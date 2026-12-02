# Development Rules

Use the skills that fit the task. Design principles: YAGNI, KISS, DRY.

## General
- **File Naming**: descriptive names that start with the domain prefix, so Grep/Glob finds a whole group at once and an LLM knows the purpose without opening the file; kebab-case (snake_case / PascalCase where the language requires).
- **File Layout**: **Fewer, fuller files (all languages):** add new code to the existing file of its domain / name prefix (`session.go`, `order-service.ts`, `billing.py`); create a file only for a new domain/prefix, or when that file would pass **2,000 lines** (the Read limit) — then split by topic. Tests pair with their code file (`<name>_test.go`, `<name>.test.ts`). Exempt: files a framework requires (routes/pages, migrations, generated code), build-tagged/platform files, one exported UI component per file. For an existing file that mixes unrelated concerns, propose the split instead of doing it unasked (CLAUDE.md → NO UNSOLICITED REFACTOR). Package/directory overloaded → see `package-cohesion.md`. Where a feature's code lives: `docs/feature-map.md`.
  - Use composition over inheritance for complex widgets
  - Reusable helpers go to the shared helper module or the owning domain file — never copied
  - Create dedicated service classes for business logic
- When looking for docs, activate `docs-seeker` skill (`context7` reference) for exploring latest docs.
- Use `gh` bash command to interact with Github features if needed
- Use `psql` bash command to query Postgres database for debugging if needed
- Use `ai-multimodal` skill for describing details of images, videos, documents, etc. if needed
- Use `ai-multimodal` skill for generating images/video, and `media-processing` skill (FFmpeg, ImageMagick) for editing and converting them
- Use `debug` skill for analyzing code, debugging, etc. if needed
- Implement the real code — no simulated or mocked implementations standing in for the feature.

## Code Quality Guidelines
- Read and follow codebase structure and code standards in `./docs`
- Lint pragmatically; the bar is no syntax errors and code that compiles
- Prioritize functionality and readability over strict style enforcement and code formatting
- Use reasonable code quality standards that enhance developer productivity
- Use try catch error handling & cover security standards
- Use `code-reviewer` agent to review code when the change is high-risk (auth/secrets/payments/DB schema/migration/public API/CI/deploy/destructive FS) or large-diff, or when the user requests it — not mandatory for small low-risk changes

## Pre-commit/Push Rules
- Run linting before commit
- Run tests before push (DO NOT ignore failed tests just to pass the build or github actions)
- Keep commits focused on the actual code changes
- **DO NOT** commit and push any confidential information (such as dotenv files, API keys, database credentials, etc.) to git repository!
- Create clean, professional commit messages without AI references. Use conventional commit format.

## Code Implementation
- **DO NOT** create new enhanced files, update to the existing files directly.

## Visual Aids
- Use `/preview --explain` when explaining unfamiliar code patterns or complex logic
- Use `/preview --diagram` for architecture diagrams and data flow visualization
- Use `/preview --slides` for step-by-step walkthroughs and presentations
- Use `/preview --ascii` for terminal-friendly diagrams (no browser needed to understand)
- Add `--html` to any generation flag for self-contained HTML output (opens in browser, no server needed)
- **Plan context:** Active plan determined from `## Plan Context` in hook injection; visuals save to `{plan_dir}/visuals/`
- If no active plan, fallback to `plans/visuals/` directory
- For Mermaid diagrams, use `/mermaidjs-v11` skill for v11 syntax rules
- See `primary-workflow.md` → Step 6 for workflow integration