import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { assess, record, sha256 } from '../index.js'

const root = mkdtempSync(join(tmpdir(), 'demo-app-'))
try {
  writeFileSync(join(root, 'result'), '42')
  const policy = {
    task: 'demo-1', run: 'run-1', since: Date.now(), minTests: 1,
    artifacts: [{ path: 'result', digest: sha256('42') }]
  }
  function run(expected) {
    writeFileSync(join(root, 'sum.test.cjs'), `
      const test = require('node:test')
      const assert = require('node:assert/strict')
      test('sum', () => assert.equal(40 + 2, ${expected}))
    `)
    return record(root, policy)
  }

  function show(label, checks, expected) {
    const result = assess(root, { policy, blockers: [], checks })
    const codes = result.reasons.map(r => r.code).join(', ')
    console.log(result.allow ? 'ALLOW' : 'DENY ', label.padEnd(10), codes || '1 passed, digest matched')
    if ((codes || 'allow') !== expected) throw Error('unexpected verdict')
  }

  const good = run(42)
  show('success', good, 'allow')
  show('missing', good.slice(0, 1), 'missing-artifact')
  const fake = { ...good[0], command: 'echo "node --test"' }
  show('imitation', [fake, good[1]], 'command')
  show('failure', run(43), 'status, exit, suite')
} finally {
  rmSync(root, { recursive: true, force: true })
}
