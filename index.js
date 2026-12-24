import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { inspect, snapshot } from './lib/tree.js'
import { counts } from './lib/counts.js'

export { snapshot, sha256 } from './lib/tree.js'
export { counts }

const command = 'node --test --test-reporter=tap'
const id = /^[a-zA-Z0-9_.-]{1,128}$/
const digest = /^[a-f0-9]{64}$/
const integer = n => Number.isSafeInteger(n) && n >= 0
const matches = pattern => value => typeof value === 'string' && pattern.test(value)
const list = item => value => Array.isArray(value) && Array.from(value).every(item)
const shape = fields => value => value !== null && typeof value === 'object' &&
  !Array.isArray(value) && Object.keys(value).length === Object.keys(fields).length &&
  Object.entries(fields).every(([key, valid]) => Object.hasOwn(value, key) && valid(value[key]))

const artifact = {
  path: matches(/^[a-zA-Z0-9_-][\w.-]*(?:\/[a-zA-Z0-9_-][\w.-]*)*$/),
  digest: matches(digest)
}
const policyShape = shape({
  task: matches(id), run: matches(id), since: integer,
  minTests: n => integer(n) && n > 0, artifacts: list(shape(artifact))
})
const common = {
  id: matches(id), task: matches(id), run: matches(id),
  start: integer, end: integer, observed: integer,
  before: matches(digest), after: matches(digest),
  status: s => s === 'passed' || s === 'failed'
}
const suite = shape({
  ...common, command: s => typeof s === 'string',
  output: s => typeof s === 'string', exit: n => integer(n) && n <= 255
})
const readback = shape({ ...common, ...artifact })
const request = shape({
  policy: policyShape, blockers: list(s => typeof s === 'string'),
  checks: list(c => suite(c) || readback(c))
})

function validate(input) {
  if (!request(input)) throw new TypeError('invalid-input')
  const { artifacts } = input.policy
  const paths = new Set(artifacts.map(a => a.path))
  if (!paths.size || paths.size !== artifacts.length || paths.has('.git') ||
      artifacts.some(a => a.path.startsWith('.git/'))) throw new TypeError('invalid-policy')
}

export function record(root, policy) {
  validate({ policy, checks: [], blockers: [] })
  const { task, run } = policy
  const before = snapshot(root)
  const start = Date.now()
  const child = spawnSync(process.execPath, command.split(' ').slice(1), {
    cwd: root, encoding: 'utf8', timeout: 30000, maxBuffer: 4 * 1024 ** 2,
    env: { PATH: process.env.PATH }
  })
  const end = Date.now()
  if (child.error || child.status === null) throw Error('runner-unavailable')
  const readStart = Date.now()
  const tree = inspect(root)
  const readEnd = Date.now()
  const checks = [{
    id: randomUUID(), task, run, start, end, observed: end, before, after: tree.digest,
    status: child.status === 0 ? 'passed' : 'failed',
    command, exit: child.status, output: child.stdout
  }]
  for (const artifact of policy.artifacts) {
    const digest = tree.files.get(artifact.path)
    if (digest) checks.push({
      id: randomUUID(), task, run, start: readStart, end: readEnd, observed: readEnd,
      before: tree.digest, after: tree.digest, path: artifact.path, digest,
      status: digest === artifact.digest ? 'passed' : 'failed'
    })
  }
  return checks
}

export function assess(root, input) {
  validate(input)
  const { policy, blockers, checks } = input
  const now = Date.now()
  const tree = inspect(root)
  const reasons = []
  function reject(code, observed, check) {
    reasons.push({ code, observed, ...(check && { id: check.id }) })
  }
  if (blockers.length) reject('blocked', blockers)
  if (policy.since > now) reject('time', policy.since)
  const seen = new Set()
  const pending = new Map(policy.artifacts.map(a => [a.path, a.digest]))
  const runs = checks.filter(c => Object.hasOwn(c, 'command'))
  if (!runs.length) reject('missing-tests', 0)
  if (runs.length > 1) reject('duplicate', runs.length)

  for (const c of checks) {
    if (seen.has(c.id)) reject('duplicate', c.id, c)
    seen.add(c.id)
    if (c.id === policy.task || c.id === policy.run) reject('self', c.id, c)
    if (c.task !== policy.task || c.run !== policy.run) reject('identity', [c.task, c.run], c)
    if (c.start < policy.since || c.start > c.end || c.end > now || c.observed !== c.end)
      reject('time', [c.start, c.end, c.observed], c)
    if (c.before !== tree.digest || c.after !== tree.digest)
      reject('revision', { before: c.before, after: c.after, current: tree.digest }, c)
    if (c.status !== 'passed') reject('status', c.status, c)

    if (Object.hasOwn(c, 'command')) {
      if (c.command !== command) reject('command', c.command, c)
      if (c.exit !== 0) reject('exit', c.exit, c)
      const result = counts(c.output, true)
      if (!result) reject('summary', null, c)
      else if (result.failed || result.skipped) reject('suite', result, c)
      else if (result.passed < policy.minTests) reject('minimum', result.passed, c)
    } else {
      if (runs.length && c.start < runs[0].end) reject('time', c.start, c)
      if (!pending.has(c.path)) reject('unexpected', c.path, c)
      if (pending.get(c.path) !== c.digest || tree.files.get(c.path) !== c.digest)
        reject('digest', { recorded: c.digest, current: tree.files.get(c.path) ?? null }, c)
      pending.delete(c.path)
    }
  }
  for (const path of pending.keys()) reject('missing-artifact', path)
  return { allow: reasons.length === 0, reasons }
}
