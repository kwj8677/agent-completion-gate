#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { assess } from '../index.js'

const args = process.argv.slice(2)
if (args.length === 1 && args[0] === '--help') {
  console.log(`agent-completion-gate [file|-]
Read {policy, blockers, checks} from file or stdin in the workspace.
0 allow   1 deny   2 invalid input or observation error`)
} else {
  try {
    if (args.length > 1 || (args[0]?.startsWith('-') && args[0] !== '-')) throw new TypeError('invalid-input')
    const raw = readFileSync(!args.length || args[0] === '-' ? 0 : args[0])
    const input = JSON.parse(new TextDecoder('utf8', { fatal: true }).decode(raw))
    const result = assess('.', input)
    console.log(JSON.stringify(result))
    process.exitCode = result.allow ? 0 : 1
  } catch (error) {
    const code = error instanceof SyntaxError ? 'invalid-json' :
      error instanceof TypeError ? 'invalid-input' : 'read-error'
    console.log(JSON.stringify({ allow: false, reasons: [{ code, observed: null }] }))
    process.exitCode = 2
  }
}
