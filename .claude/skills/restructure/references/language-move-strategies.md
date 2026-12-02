# Language Move Strategies

How to move one prefix cluster into `<dir>/<prefix>/` per language. The file set is exactly `clusters[].files` from the scan JSON, plus each file's companion test (`_test.go` Go, `.test.ts`/`.spec.ts` TS/JS, `test_*.py` Python). Never glob by prefix: globs pull in generated files the detector excludes (`*.pb.go`, `*_gen.go`) and miss names like `merge.go`, `mergeFoo.go`, `merge-x.go`. Generated files matching the prefix are listed in the dry-run for the user to decide; never moved automatically. Used by `/restructure` step 3d. Always dry-run first; never touch files outside the cluster and its direct references.

## Go

1. `git mv` each file in `clusters[].files` (and its `_test.go`) into `<dir>/<prefix>/` (keeps history).
2. Change the `package` clause in moved files to the new package name (`package <prefix>`). Tests: `_test.go` of the cluster move with it.
3. Symbols the moved files use from old neighbours, or neighbours use from the moved files, and which are lower-case → export them (rename to upper-case) and update usages. List them in the dry-run.
4. Run `goimports -w` (or `gofmt` + manual imports) on moved and edited files.
5. Update the parent's callers: import `<module>/<dir>/<prefix>` and qualify references (`<prefix>.Foo`).
6. **Child must not import parent.** If a moved file needs a parent symbol → `import cycle not allowed` risk. Stop and ask: extract shared types/interfaces to a third package, or keep the file in the parent.
7. Gate: `go build ./... && go vet ./<dir>/...`, then `go test ./<dir>/...`.

## TypeScript / JavaScript

1. Use `/codemod` with ts-morph `sourceFile.moveToDirectory(...)` (or jscodeshift for plain JS) so imports across the repo are rewritten.
2. Review by hand what the engine misses: barrel `index.ts` re-exports, tsconfig path aliases, `jest.mock('<path>')` / `vi.mock` strings, dynamic `import()` and `require()` with computed paths, build config file lists.
3. Gate: `tsc --noEmit` (or project build), then the existing test suite. Mock and dynamic-import breakage shows up only in tests — no tests → report "not confirmed".

## Python

1. `git mv` each file in `clusters[].files` (and its `test_*.py`) into `<dir>/<prefix>/`, add `<dir>/<prefix>/__init__.py` (re-export public names if callers should keep importing from the parent).
2. Rewrite imports (`from <dir>.<prefix>_x import` → `from <dir>.<prefix>.x import`); watch relative imports in moved files.
3. Gate: `python -m compileall <dir>` plus the existing test runner (`pytest`).

## Other languages

No strategy defined. Ask the user which move tool and compile command to use before proceeding.
