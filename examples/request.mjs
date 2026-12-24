import { record, sha256 } from '../index.js'

const policy = {
  task: 'demo-1', run: 'run-1', since: Date.now(), minTests: 1,
  artifacts: [{ path: 'result', digest: sha256('42') }]
}
const checks = record('.', policy)
console.log(JSON.stringify({ policy, blockers: [], checks }))
