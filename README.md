# agent-completion-gate

[![MIT](.github/license.svg)](LICENSE) [![Node](.github/node.svg)](package.json) [![CI matrix](.github/ci.svg)](.github/workflows/ci.yml) · [한국어](README.ko.md)

**Let an agent stop only when its tests and artifacts match the code on disk.**

A synchronous ESM library and a read-only decision CLI for Node 22+. Zero npm dependencies. The CI badge links to the configured matrix.

## 30 seconds from a checkout

~~~sh
npm test
npm run demo
~~~

~~~text
> agent-completion-gate@1.0.0 demo
> node examples/demo.mjs

ALLOW success    1 passed, digest matched
DENY  missing    missing-artifact
DENY  imitation  command
DENY  failure    status, exit, suite
~~~

- **success** — A real child passed one test. The result file matched the expected SHA-256.
- **missing** — Removing the file receipt left a green run with an uncovered requirement.
- **imitation** — Even a valid output copied onto an echo command failed the command check.
- **failure** — A deliberately wrong assertion surfaced through status, exit code and TAP counts.

[examples/demo.mjs](examples/demo.mjs) · The demo asserts the decisions and removes its temporary directory.

## Installation

This version is not on npm. Run `node bin/gate.js --help` or import from `./index.js` in a checkout. To use the package from another project, run the following there with the checkout path. You can substitute a verified Git URL pinned to a commit when one is available.

~~~sh
npm install /tmp/agent-completion-gate
npx --no-install agent-completion-gate --help
~~~

The package exports its ESM entry and TypeScript declarations via `exports` and `types`. After installation use

~~~js
import { assess, record } from 'agent-completion-gate'
~~~

## Quick start

Run each block from the project root in a POSIX shell. The library example checks the license in this checkout. The CLI example checks an answer in a temporary workspace.

~~~sh
node --input-type=module <<'JS'
import { assess, record, sha256 } from './index.js'
import { readFileSync } from 'node:fs'

const policy = {
  task: 'demo-1', run: 'run-1', since: Date.now(), minTests: 1,
  artifacts: [{ path: 'LICENSE', digest: sha256(readFileSync('LICENSE')) }]
}
const checks = record('.', policy)
console.log(assess('.', { policy, checks, blockers: [] }))
JS
~~~

This pins a pre-run baseline for illustration. In production choose expected bytes independently before the agent works.

~~~sh
(
  set -eu
  project="$PWD"
  dir=$(mktemp -d)
  trap 'rm -rf "$dir"' EXIT
  cd "$dir"
  printf 42 > result
  printf "%s\n" "require('node:test')('sum', () => require('node:assert').strictEqual(40+2,42))" > sum.test.cjs
  node "$project/examples/request.mjs" | node "$project/bin/gate.js" -
)
~~~

Expect `{"allow":true,"reasons":[]}`. After local installation, use the bin name `agent-completion-gate`.

## Stop path

~~~mermaid
flowchart TD
  A[Agent requests stop] --> R[record: snapshot before]
  R --> T[Run Node tests]
  T --> F[Snapshot after and read files]
  F --> C[Test and file checks]
  C --> G{assess: revision, time, counts, artifacts}
  P[Policy and blockers] --> G
  G -->|all match| Y[Allow stop]
  G -->|failure or gap| N[Deny with codes and observations]
~~~

~~~text
Stop -> record: before -> tests -> after + file reads
                                       |
                                    checks
                                       v
policy + blockers -> assess: revision, time, counts, artifacts
                         |-- ALLOW
                         +-- DENY -> reasons + observations
~~~

## Why a command string cannot prove success

An echo can print a runner name. A shell can hide a failed process behind a successful pipe. A passing run can predate the last edit. The recorder invokes the current Node binary directly with fixed arguments. The gate requires exactly `node --test --test-reporter=tap`, one complete summary, exit zero and matching snapshots. Wrappers, quoted equivalents, extra flags, npm scripts, other runners and prose are unsupported.

## API · [index.d.ts](index.d.ts)

Synchronous ESM. Run the examples separately from the checkout root. All workspace functions take a directory path string. Use an isolated tree with trusted tests.

### `record(root: string, policy: Policy): Check[]`

Supply task and run IDs, a millisecond boundary, a positive minimum and distinct expected files as specified below. Runs the fixed Node suite once between snapshots. Returns one test check followed by checks for existing files. A failed test produces evidence. Missing files are omitted.

Throws the validation and snapshot errors below. A spawn error, timeout, buffer overflow or signal termination raises `runner-unavailable`.

~~~js
import { record, sha256 } from './index.js'
import { readFileSync } from 'node:fs'
const policy = {
  task: 'demo-1', run: 'run-1', since: Date.now(), minTests: 1,
  artifacts: [{ path: 'LICENSE', digest: sha256(readFileSync('LICENSE')) }]
}
console.log(record('.', policy).map(check => check.status))
~~~

### `assess(root: string, input: Request): Verdict`

Pass the controller’s policy, current string array of blockers and recorded checks. Reads the tree again without executing commands. Returns `{allow, reasons}` with every detected mismatch. Empty checks yield a denial. Both assess and record throw TypeError with message `invalid-input` for shape errors, unknown fields or invalid paths including .git, and `invalid-policy` for empty or duplicate artifact lists. Snapshot exceptions propagate. Treat any exception as a blocked stop.

~~~js
import { assess, sha256 } from './index.js'
const policy = { task: 'demo-1', run: 'run-1', since: 0, minTests: 1,
  artifacts: [{ path: 'result', digest: sha256('42') }] }
const verdict = assess('.', { policy, blockers: [], checks: [] })
console.log(verdict.reasons.map(r => r.code)) // ['missing-tests', 'missing-artifact']
~~~

### `snapshot(root: string, between?: () => void): string`

Returns a lowercase SHA-256 revision from two scans. The optional synchronous diagnostic callback runs once between them. Its errors propagate. An existing file or final symlink as root raises `invalid-root`. Internal links and special files raise `unsupported-entry`. Detected drift raises `unstable`. More than 10,000 files or 64 MiB raises `scan-limit`. Missing or unreadable paths can throw native filesystem errors. Invalid UTF-8 names can throw TypeError.

~~~js
import { snapshot } from './index.js'
console.log(snapshot('.').length) // 64
~~~

### `sha256(data: string | Uint8Array): string`

Hashes UTF-8 text or bytes, including Buffer, to 64 lowercase hex digits. Unsupported input such as a number throws TypeError.

~~~js
import { sha256 } from './index.js'
console.log(sha256('42') === sha256(Buffer.from('42'))) // true
~~~

### `counts(output: string, single?: boolean): Summary | null`

Read ordered tests, pass, fail and skipped lines with # or ℹ prefixes. Incomplete or inconsistent totals, zero tests, nonzero cancelled or todo, and absent summaries return null. With single=true the gate requires one group. Otherwise the first failure wins, then the first group with skips, then the largest total. Repeats never add up. Use a string or expect a TypeError for values without split.

~~~js
import { counts } from './index.js'
console.log(counts('# tests 1\n# pass 1\n# fail 0\n# skipped 0', true))
// { total: 1, passed: 1, failed: 0, skipped: 0 }
~~~

## Denial guide

Inspect every reason. Preserve the policy and regenerate checks after repairs. A missing current file has a null digest.

| Code | Meaning | observed | Next action |
| --- | --- | --- | --- |
| `blocked` | Unresolved work | `blockers[]` | Resolve each item with the controller |
| `missing-tests` | No test receipt | `0` | Run record again |
| `missing-artifact` | No file receipt | `path` | Produce the file before recording |
| `duplicate` | Multiple suites or reused ID | `count / id` | Collect one fresh batch |
| `self` | Check ID equals task or run | `id` | Issue an independent check ID |
| `identity` | Different task or run | `[task, run]` | Collect under the current policy |
| `time` | Stale, future or misordered check | `since / start / [start, end, observed]` | Check clocks and reobserve after tests |
| `revision` | Tree changed | `{before, after, current}` | Freeze writes and rerun |
| `status` | Reported failure | `failed` | Inspect runner or file result |
| `command` | Invocation differs | `command` | Use record with fixed arguments |
| `exit` | Nonzero exit | `exit` | Fix the failing process |
| `summary` | No unique valid summary | `null` | Capture full TAP stdout once |
| `suite` | Failures or skips | `{total, passed, failed, skipped}` | Fix failures and enable skipped tests |
| `minimum` | Insufficient passes | `passed` | Run the required coverage |
| `unexpected` | Extra or repeated file | `path` | Collect only declared paths once |
| `digest` | File differs from policy or disk | `{recorded, current}` | Rebuild from approved inputs and reread |

## CLI · JSON

~~~sh
node bin/gate.js --help
node bin/gate.js /tmp/request.json
node bin/gate.js < /tmp/request.json
~~~

Run inside the measured directory. No argument or a single dash reads stdin. A file path selects the request only. The CLI never launches the submitted command. Use UTF-8 and unique keys. The following valid request intentionally lacks both checks.

~~~json
{
  "policy": {
    "task": "demo-1",
    "run": "run-1",
    "since": 0,
    "minTests": 1,
    "artifacts": [
      { "path": "result", "digest": "73475cb40a568e8da8a045ced110137e159f890ac4da883b6b17dc651b3a8049" }
    ]
  },
  "blockers": [],
  "checks": []
}
~~~

~~~json
{"allow":false,"reasons":[{"code":"missing-tests","observed":0},{"code":"missing-artifact","observed":"result"}]}
~~~

| Exit | allow | Meaning |
| --- | --- | --- |
| 0 | true | All requirements met |
| 1 | false | Evidence gap, blocker or failed observation |
| 2 | false | `invalid-json`, `invalid-input`, `read-error` |

Stdout contains one verdict except for help. Each reason has a code, observed value or null and optional check ID. Unknown fields are errors. See the [Code](index.d.ts).

### Evidence schema

All fields below are required for the indicated type. A command alone is invalid. Use the [request generator](examples/request.mjs).

| Scope | Fields and invariants |
| --- | --- |
| policy | Stable task, fresh run, since in Unix milliseconds, positive integer minTests, one or more distinct artifact paths. |
| blockers | String array from the controller. Any entry vetoes completion. |
| checks | Exactly one test and one file receipt per declared path. No extras. |
| id, task, run | 1–128 ASCII letters, digits, dots, underscores or hyphens. Match policy identities. Each check ID must be unique and distinct from both. |
| start, end, observed | `since ≤ start ≤ end = observed ≤ now` · Nonnegative safe integer milliseconds. File reads start after or at test end. |
| before, after, status | Both revisions equal the current digest. Only passed qualifies. failed is a denial. |
| command, exit, output | Test only. Exact string above, integer 0–255, full runner stdout string. |
| path, digest | Policy artifact and file check. Relative slash-separated components starting in an ASCII letter, digit, underscore or hyphen, then those characters or dots. Lowercase 64-digit SHA-256 must match both policy and disk. |

### Revision semantics

Two sorted walks compare paths, modes, sizes and file bytes, including ignored and untracked files. Only the top-level .git entry is excluded. Metadata including inode and change time is checked for stability during observation. Links inside the tree, special entries, invalid UTF-8 names and detected drift abort collection. Limits per scan are 10,000 files and 64 MiB. Identical trees can share a digest across directories. Keep logs and receipts elsewhere.

## Agent loop and CI

On each stop request, freeze edits. The controller picks a fresh run and boundary, retrieves approved digests and reads current blockers. Run record in an isolated checkout. Immediately assess against that same tree. Catch exceptions as a blocked stop. Return reasons to the agent, refresh the run after repairs and allow termination only on explicit success. In CI keep the trusted verifier outside the measured checkout, pipe its request to the CLI and require exit 0. Propagate producer failures with pipefail.

## Security and limits

The controller owns policy and evidence. Never accept a request authored by the agent. IDs detect direct reuse, but cannot establish human independence. There are no signatures, replay database or automatic expiry. Trust the clock, tests, Node and recorder. Test code can execute arbitrary operations and print misleading summaries. The recorder supplies only PATH, caps each output stream at 4 MiB and requests termination after 30 seconds. Isolate it. Snapshots cannot catch transient edits restored between observations, hostile races, external imports or network state. JSON uses the last duplicate key. Protect logs and bound input size. [Security](SECURITY.md)

## Local verification

Linux · Node v22.23.5 · npm 10.9.9. All 24 tests passed. Demo decisions are shown above. Git is used by one fixture. We parsed the workflow YAML and ran `npm test` and `npm run demo` locally. The workflow has not run on GitHub Actions. Node 24, Windows, macOS and real agent integrations remain unverified. [Changelog](CHANGELOG.md) · [MIT](LICENSE)
