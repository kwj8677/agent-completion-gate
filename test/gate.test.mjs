import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, chmodSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { assess, record, snapshot, counts, sha256 } from '../index.js'

function setup(t, source = "require('node:test')('sum', () => {})") {
  const root = mkdtempSync(join(tmpdir(), 'demo-app-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  writeFileSync(join(root, 'sum.test.cjs'), source)
  writeFileSync(join(root, 'result'), '42')
  const policy = {
    task: 'demo-1', run: 'run-1', since: Date.now(),
    minTests: 1, artifacts: [{ path: 'result', digest: sha256('42') }]
  }
  return { root, policy }
}

function sample(t, source) {
  const { root, policy } = setup(t, source)
  return { root, input: { policy, blockers: [], checks: record(root, policy) } }
}

function denied(root, input, code) {
  const result = assess(root, input)
  assert.equal(result.allow, false)
  assert.ok(result.reasons.some(r => r.code === code), JSON.stringify(result))
  return result.reasons
}

test('real suite and independent readback', t => {
  const { root, input } = sample(t)
  assert.deepEqual(assess(root, input), { allow: true, reasons: [] })
})

test('failed child reports observations', t => {
  const { root, input } = sample(t, "require('node:test')('sum', () => { throw Error() })")
  const reasons = denied(root, input, 'exit')
  assert.equal(reasons.find(r => r.code === 'exit').observed, 1)
  assert.equal(reasons.find(r => r.code === 'suite').observed.failed, 1)
})

test('real skipped suite', t => {
  const { root, input } = sample(t, "require('node:test').skip('sum', () => {})")
  denied(root, input, 'suite')
})

test('test writes to workspace', t => {
  const { root, input } = sample(t, "require('node:fs').writeFileSync('extra','x')")
  denied(root, input, 'revision')
})

test('absence, blockers, and exact coverage', t => {
  const { root, input } = sample(t)
  const [suite, file] = input.checks
  denied(root, { ...input, checks: [] }, 'missing-tests')
  denied(root, { ...input, checks: [suite] }, 'missing-artifact')
  denied(root, { ...input, blockers: ['pending'] }, 'blocked')
  denied(root, { ...input, checks: [suite, file, file] }, 'duplicate')
  input.policy.artifacts.push({ path: 'another', digest: sha256('42') })
  denied(root, input, 'missing-artifact')
})

test('only the fixed invocation qualifies', t => {
  const { root, input } = sample(t)
  for (const command of ['echo "node --test"', "bash -c 'echo ok'", 'npm test:fake',
    'node --test; true', 'node --test | cat', 'node --test `id`', '$RUN', '"node" --test',
    'npm test', 'pytest', 'node --test ../other', 'node --test && node --test']) {
    input.checks[0].command = command
    denied(root, input, 'command')
  }
})

test('independent rejection paths', t => {
  const { root, input } = sample(t)
  const [suite, file] = input.checks
  for (const [field, value, code] of [
    ['status', 'failed', 'status'], ['exit', 7, 'exit'], ['output', 'passed 10/10', 'summary'],
    ['output', summary(1, 0, 1, 0), 'suite'], ['run', 'other', 'identity'],
    ['id', file.id, 'duplicate'], ['id', input.policy.task, 'self'],
    ['observed', suite.end - 1, 'time'], ['start', input.policy.since - 1, 'time'],
    ['end', Date.now() + 60000, 'time']
  ]) {
    denied(root, { ...input, checks: [{ ...suite, [field]: value }, file] }, code)
  }
  input.policy.minTests = 2
  denied(root, input, 'minimum')
  file.digest = sha256('43')
  denied(root, input, 'digest')
  writeFileSync(join(root, 'new'), 'new')
  denied(root, input, 'revision')
})

function summary(total, pass, fail, skip) {
  return `# tests ${total}\n# pass ${pass}\n# fail ${fail}\n# skipped ${skip}\n`
}

test('compound output never sums repeats or masks a failed run', () => {
  const ok = summary(2, 2, 0, 0)
  assert.equal(counts(ok + ok).total, 2)
  assert.equal(counts(summary(2, 1, 1, 0) + ok).failed, 1)
  assert.equal(counts(ok + summary(2, 1, 0, 1)).skipped, 1)
  for (const output of ['', 'passed 10/10', ok + '# tests 1', ok + '# fail 1',
    ok.replace('# skipped 0', ''), summary(2, 1, 0, 0)]) assert.equal(counts(output), null)
})

test('tracked, ignored, untracked and executable bytes', t => {
  const { root } = setup(t)
  const git = (...args) => assert.equal(spawnSync('git', args, { cwd: root }).status, 0)
  git('init', '-q')
  git('add', 'result')
  let last = snapshot(root)
  for (const name of ['result', '.gitignore', 'ignored', 'extra']) {
    writeFileSync(join(root, name), 'ignored')
    assert.notEqual(snapshot(root), last)
    last = snapshot(root)
  }
  chmodSync(join(root, 'result'), 0o755)
  assert.notEqual(snapshot(root), last)
})

test('links and mutation during scan fail closed', t => {
  const { root } = setup(t)
  assert.throws(() => snapshot(root, () => writeFileSync(join(root, 'result'), '43')))
  symlinkSync('..', join(root, 'outside'))
  assert.throws(() => snapshot(root))
})

test('CLI JSON contract and incomplete records', t => {
  const { root, input } = sample(t)
  function cli(data, expected) {
    const result = spawnSync(process.execPath, [resolve('bin/gate.js')], { cwd: root, input: data, encoding: 'utf8' })
    assert.equal(result.status, expected, result.stdout + result.stderr)
    const verdict = JSON.parse(result.stdout)
    assert.equal(verdict.allow, expected === 0)
    if (expected === 2) assert.equal(verdict.reasons[0].code, data === '{' ? 'invalid-json' : 'invalid-input')
  }
  cli(JSON.stringify(input), 0)
  cli(JSON.stringify({ ...input, checks: [] }), 1)
  for (const data of ['{', 'null', '{}', '[]', JSON.stringify({ ...input, checks: [{ command: 'node --test' }] })]) cli(data, 2)
  for (const key of Object.keys(input.checks[0])) {
    const copy = structuredClone(input)
    delete copy.checks[0][key]
    assert.throws(() => assess(root, copy))
  }
})
test('readback is checked against both the policy and disk', t => {
  const { root, input } = sample(t)
  const file = input.checks[1]
  input.policy.artifacts[0].digest = file.digest = sha256('wrong')
  denied(root, input, 'digest')
  file.start = input.checks[0].end - 1
  denied(root, input, 'time')
  file.path = 'result.other'
  denied(root, input, 'unexpected')
  for (const path of ['../result', '/tmp/result', '.git/config', 'a/../result']) {
    input.policy.artifacts[0].path = path
    assert.throws(() => assess(root, input))
  }
})

test('a new boundary invalidates the old run even for identical bytes', t => {
  const { root, input } = sample(t)
  input.policy.since = input.checks[0].start + 1
  denied(root, input, 'time')
})

test('missing file and mismatched content in real collection', t => {
  const { root, policy } = setup(t)
  policy.artifacts.push({ path: 'missing', digest: sha256('') })
  policy.artifacts[0].digest = sha256('wrong')
  const checks = record(root, policy)
  const input = { policy, checks, blockers: [] }
  denied(root, input, 'missing-artifact')
  denied(root, input, 'status')
  denied(root, input, 'digest')
})

test('one execution must have one complete final summary', t => {
  const { root, input } = sample(t)
  const check = input.checks[0]
  check.output += check.output
  denied(root, input, 'summary')
})

test('multiple independent artifacts', t => {
  const { root, policy } = setup(t)
  writeFileSync(join(root, 'second'), 'ok')
  policy.artifacts.push({ path: 'second', digest: sha256('ok') })
  const input = { policy, checks: record(root, policy), blockers: [] }
  assert.equal(assess(root, input).allow, true)
  input.checks[2].id = policy.run
  denied(root, input, 'self')
})

test('informational summaries and incomplete or inconsistent totals', () => {
  const ok = summary(2, 2, 0, 0)
  assert.deepEqual(counts(ok.replaceAll('#', 'ℹ')), { total: 2, passed: 2, failed: 0, skipped: 0 })
  for (const text of ['', 'passed 10/10', ok + '# cancelled 1', ok + '# todo 1',
    summary(3, 1, 0, 1), summary(1, 1, 1, 0)]) assert.equal(counts(text), null)
})

test('all skipped counts and repeated suites cannot authorize a stop', t => {
  const { root, input } = sample(t)
  const [run, file] = input.checks
  denied(root, { ...input, checks: [run, { ...run, id: 'again' }, file] }, 'duplicate')
  denied(root, { ...input, checks: [file] }, 'missing-tests')
  run.output = summary(2, 0, 0, 2)
  denied(root, input, 'suite')
})

test('file identity, clock ordering and command whitespace are exact', t => {
  const { root, input } = sample(t)
  const [run, file] = input.checks
  for (const field of ['task', 'run']) {
    denied(root, { ...input, checks: [run, { ...file, [field]: 'other' }] }, 'identity')
  }
  const original = run.command
  for (const command of [' ' + original, original + ' ', original.replace(' ', '  ')]) {
    denied(root, { ...input, checks: [{ ...run, command }, file] }, 'command')
  }
  file.start = file.end + 1
  denied(root, input, 'time')
  file.start = file.end
  input.policy.since = Number.MAX_SAFE_INTEGER
  denied(root, input, 'time')
})

test('closed schemas for files, identifiers and policy paths', t => {
  const { root, input } = sample(t)
  const [, file] = input.checks
  const invalid = { message: 'invalid-input' }
  assert.throws(() => assess(root, { ...input, extra: true }), invalid)
  for (const key of Object.keys(file)) {
    const copy = structuredClone(input)
    delete copy.checks[1][key]
    assert.throws(() => assess(root, copy), invalid)
  }
  for (const key of ['task', 'run', 'id']) {
    for (const value of ['', 'two words', 'a'.repeat(129)]) {
      const copy = structuredClone(input)
      copy.checks[1][key] = value
      assert.throws(() => assess(root, copy), invalid)
      if (key !== 'id') assert.throws(() => record(root, { ...input.policy, [key]: value }), invalid)
    }
  }
  for (const path of ['.git', '.git/info']) {
    const artifacts = [{ path, digest: sha256('') }]
    assert.throws(() => record(root, { ...input.policy, artifacts }), invalid)
  }
  const [a] = input.policy.artifacts
  for (const artifacts of [[], [a, a]]) {
    assert.throws(() => record(root, { ...input.policy, artifacts }), { message: 'invalid-policy' })
  }
})

test('CLI accepts a request path and distinguishes usage from read errors', t => {
  const { root, input } = sample(t)
  const file = join(setup(t).root, 'request.json')
  writeFileSync(file, JSON.stringify(input))
  function invoke(arg, status) {
    const child = spawnSync(process.execPath, [resolve('bin/gate.js'), arg], { cwd: root, encoding: 'utf8' })
    assert.equal(child.status, status, child.stdout)
    return child.stdout
  }
  assert.equal(JSON.parse(invoke(file, 0)).allow, true)
  assert.match(invoke('--help', 0), /agent-completion-gate \[file\|-\]/)
  assert.equal(JSON.parse(invoke('--unknown', 2)).reasons[0].code, 'invalid-input')
  assert.equal(JSON.parse(invoke(file + '.missing', 2)).reasons[0].code, 'read-error')
})

test('record filters inherited variables and omits missing artifacts', t => {
  const { root, policy } = setup(t, `
    require('node:test')('environment', () => console.log('probe=' + process.env.DEMO_PROBE))
  `)
  const previous = process.env.DEMO_PROBE
  process.env.DEMO_PROBE = 'sample-value'
  try {
    policy.artifacts.push({ path: 'absent', digest: sha256('') })
    const checks = record(root, policy)
    assert.match(checks[0].output, /probe=undefined/)
    assert.doesNotMatch(checks[0].output, /sample-value/)
    assert.equal(checks.length, 2)
    assert.deepEqual(denied(root, { policy, blockers: [], checks }, 'missing-artifact'),
      [{ code: 'missing-artifact', observed: 'absent' }])
  } finally {
    if (previous === undefined) delete process.env.DEMO_PROBE
    else process.env.DEMO_PROBE = previous
  }
})

test('invalid roots include directory links with trailing slashes', t => {
  const { root } = setup(t)
  const link = join(setup(t).root, 'alias')
  symlinkSync(root, link)
  for (const path of [link, link + '/', join(root, 'result')])
    assert.throws(() => snapshot(path), { message: 'invalid-root' })
})

test('equivalent trees share a revision and only root Git metadata is excluded', t => {
  const { root } = setup(t)
  const baseline = snapshot(setup(t).root)
  assert.equal(snapshot(root), baseline)
  writeFileSync(join(root, '.git'), 'metadata')
  assert.equal(snapshot(root), baseline)
  const nested = join(root, 'nested', '.git')
  mkdirSync(nested, { recursive: true })
  const before = snapshot(root)
  writeFileSync(join(nested, 'config'), 'demo')
  assert.notEqual(snapshot(root), before)
})
