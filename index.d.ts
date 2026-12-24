export interface Artifact {
  path: string
  digest: string
}

export interface Policy {
  task: string
  run: string
  since: number
  minTests: number
  artifacts: Artifact[]
}

export interface Observation {
  id: string
  task: string
  run: string
  start: number
  end: number
  observed: number
  before: string
  after: string
  status: 'passed' | 'failed'
}

export interface TestCheck extends Observation {
  command: string
  exit: number
  output: string
}

export interface FileCheck extends Observation, Artifact {}

export type Check = TestCheck | FileCheck

export interface Request {
  policy: Policy
  blockers: string[]
  checks: Check[]
}

export type Code = 'blocked' | 'missing-tests' | 'missing-artifact' | 'duplicate'
  | 'self' | 'identity' | 'time' | 'revision' | 'status' | 'command' | 'exit'
  | 'summary' | 'suite' | 'minimum' | 'unexpected' | 'digest'

export interface Reason {
  code: Code
  id?: string
  observed: unknown
}

export interface Verdict {
  allow: boolean
  reasons: Reason[]
}

export interface Summary {
  total: number
  passed: number
  failed: number
  skipped: number
}

export function assess(root: string, input: Request): Verdict
export function record(root: string, policy: Policy): Check[]
export function snapshot(root: string, between?: () => void): string
export function sha256(data: string | Uint8Array): string
export function counts(output: string, single?: boolean): Summary | null
