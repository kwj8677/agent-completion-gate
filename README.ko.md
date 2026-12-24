# agent-completion-gate

[![MIT](.github/license.svg)](LICENSE) [![Node](.github/node.svg)](package.json) [![CI matrix](.github/ci.svg)](.github/workflows/ci.yml) · [English](README.md)

**지금 디스크에 있는 코드와 테스트 결과, 산출물이 일치할 때만 에이전트의 종료를 허용한다.**

Node 22+용 동기 ESM 라이브러리와 읽기 전용 판정 CLI. npm 의존성은 0개다. CI 배지는 설정한 버전 목록을 가리킨다.

## 체크아웃 후 30초 체험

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

- **success** — 자식 프로세스에서 테스트 하나가 통과했고 결과 파일의 SHA-256도 일치했다.
- **missing** — 테스트가 통과해도 파일 관찰 기록이 빠지면 거부한다.
- **imitation** — 성공 출력을 그대로 붙인 echo 명령도 거부한다.
- **failure** — 일부러 틀린 단언을 실행해 상태, 종료 코드, TAP 실패 수를 모두 확인했다.

[examples/demo.mjs](examples/demo.mjs) · 데모는 판정 결과를 검증한 뒤 임시 디렉터리를 지운다.

## 설치

이 버전은 npm에 등록되지 않았다. 체크아웃에서 `node bin/gate.js --help`를 실행하거나 `./index.js`에서 가져온다. 다른 프로젝트에서 쓸 때는 그 프로젝트에서 아래 경로를 실제 체크아웃 경로로 바꿔 실행한다. 공개 후에는 커밋을 고정한 검증된 Git URL도 쓸 수 있다.

~~~sh
npm install /tmp/agent-completion-gate
npx --no-install agent-completion-gate --help
~~~

패키지의 `exports`와 `types`가 ESM 진입점과 TypeScript 선언을 가리킨다. 설치 뒤에는 다음처럼 가져온다.

~~~js
import { assess, record } from 'agent-completion-gate'
~~~

## 빠른 시작

저장소 루트에서 POSIX 셸로 각 블록을 실행한다. 라이브러리 예제는 현재 트리의 라이선스 파일을 확인하고 CLI 예제는 임시 디렉터리에서 답을 확인한다.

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

여기서는 예시로 실행 전 파일을 기준으로 삼는다. 실제로는 에이전트가 일하기 전에 독립적으로 정한 기대값을 쓴다.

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

예상 출력 `{"allow":true,"reasons":[]}`. 로컬 설치 시 실행 파일 이름은 `agent-completion-gate`.

## 종료 판정 흐름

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

## 테스트처럼 보이는 문자열을 믿을 수 없는 이유

echo도 러너 이름을 출력할 수 있다. 파이프 끝의 성공 코드가 앞선 실패를 가릴 수 있고, 통과한 뒤 소스가 수정될 수도 있다. 기록기는 현재 Node 실행 파일에 고정 인자를 직접 넘긴다. 허용하는 명령 표기는 정확히 `node --test --test-reporter=tap` 하나다. 완전한 요약 하나, 종료 코드 0, 일치하는 스냅샷도 필요하다. 래퍼, 인용된 동치 표현, 추가 옵션, npm 스크립트, 다른 러너와 산문은 지원하지 않는다.

## API · [index.d.ts](index.d.ts)

동기 ESM이다. 각 예제는 체크아웃 루트에서 따로 실행한다. 작업공간 함수의 첫 인자는 디렉터리 경로 문자열이다. 신뢰하는 테스트가 있는 격리된 트리에서 실행한다.

### `record(root: string, policy: Policy): Check[]`

아래 스키마에 맞춰 작업·실행 ID, 밀리초 기준 시각, 양의 최소 건수와 중복 없는 기대 파일을 준다. 스냅샷 사이에 고정된 Node 테스트를 한 번 실행한다. 테스트 기록 하나 뒤에 존재하는 파일 기록이 이어진다. 실패한 테스트도 기록하며 없는 파일은 생략한다.

아래 입력 검증 및 스냅샷 오류가 발생할 수 있다. 프로세스 시작 오류, 시간 초과, 버퍼 초과, 신호 종료는 `runner-unavailable`이다.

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

제어기의 정책, 현재 차단 사유 문자열 배열, 수집한 기록을 준다. 명령 실행 없이 트리를 다시 읽고 발견한 불일치를 모두 담은 `{allow, reasons}`를 반환한다. 빈 기록은 거부한다. assess와 record 모두 구조 오류, 추가 필드, .git 등 잘못된 경로에는 `invalid-input`, 빈 산출물 목록이나 중복 경로에는 `invalid-policy` 메시지로 TypeError를 던진다. 스냅샷 오류도 전파된다. 예외가 나면 종료를 막는다.

~~~js
import { assess, sha256 } from './index.js'
const policy = { task: 'demo-1', run: 'run-1', since: 0, minTests: 1,
  artifacts: [{ path: 'result', digest: sha256('42') }] }
const verdict = assess('.', { policy, blockers: [], checks: [] })
console.log(verdict.reasons.map(r => r.code)) // ['missing-tests', 'missing-artifact']
~~~

### `snapshot(root: string, between?: () => void): string`

두 차례 스캔한 소문자 SHA-256 리비전을 반환한다. 선택적 동기 진단 콜백은 두 스캔 사이에 한 번 실행하고 오류를 전파한다. 루트가 일반 파일이나 마지막 경로 요소가 심볼릭 링크면 `invalid-root`, 내부 링크·특수 파일은 `unsupported-entry`, 감지한 변경은 `unstable`, 파일 10,000개 또는 64 MiB 초과는 `scan-limit`이다. 없는 경로나 읽기 실패는 파일 시스템 오류가 발생할 수 있다. 잘못된 UTF-8 이름은 TypeError를 일으킬 수 있다.

~~~js
import { snapshot } from './index.js'
console.log(snapshot('.').length) // 64
~~~

### `sha256(data: string | Uint8Array): string`

UTF-8 문자열이나 Buffer를 포함한 바이트 배열을 소문자 16진수 64자리로 변환한다. 숫자 같은 지원하지 않는 값은 TypeError를 던진다.

~~~js
import { sha256 } from './index.js'
console.log(sha256('42') === sha256(Buffer.from('42'))) // true
~~~

### `counts(output: string, single?: boolean): Summary | null`

접두사 # 또는 ℹ가 붙은 tests, pass, fail, skipped 줄을 순서대로 읽는다. 합계 불일치, 불완전한 요약, 테스트 0건, 양수 cancelled·todo, 요약 누락은 null이다. 게이트는 single=true로 그룹 하나만 허용한다. 기본값은 첫 실패 그룹, 첫 스킵 그룹, 가장 큰 그룹 순으로 선택한다. 반복 실행을 합산하지 않는다. split이 없는 값은 TypeError를 일으킨다.

~~~js
import { counts } from './index.js'
console.log(counts('# tests 1\n# pass 1\n# fail 0\n# skipped 0', true))
// { total: 1, passed: 1, failed: 0, skipped: 0 }
~~~

## 거부 사유 안내

모든 사유를 확인한다. 정책을 유지하고 수정 후 기록을 다시 만든다. 현재 파일이 없으면 current 해시는 null이다.

| 코드 | 의미 | observed | 다음 조치 |
| --- | --- | --- | --- |
| `blocked` | 차단 사유가 남음 | `blockers[]` | 제어기에서 각 사유를 해소한다 |
| `missing-tests` | 테스트 기록 누락 | `0` | record를 다시 실행한다 |
| `missing-artifact` | 파일 기록 누락 | `path` | 기록 전에 파일을 만든다 |
| `duplicate` | 테스트 중복 또는 ID 재사용 | `count / id` | 한 번에 새로 수집한다 |
| `self` | 작업·실행 ID를 체크에 재사용 | `id` | 독립된 체크 ID를 발급한다 |
| `identity` | 작업·실행 불일치 | `[task, run]` | 현재 정책으로 다시 수집한다 |
| `time` | 오래됐거나 미래 시각 또는 순서 오류 | `since / start / [start, end, observed]` | 시계를 확인하고 테스트 종료 후 재관찰한다 |
| `revision` | 트리 변경 | `{before, after, current}` | 쓰기를 중지하고 다시 실행한다 |
| `status` | 기록된 실패 | `failed` | 러너와 파일 결과를 확인한다 |
| `command` | 실행 문자열 불일치 | `command` | 고정 인자의 record를 사용한다 |
| `exit` | 비정상 종료 | `exit` | 실패한 프로세스를 고친다 |
| `summary` | 유효한 단일 요약 부재 | `null` | TAP 표준 출력 전체를 한 번 수집한다 |
| `suite` | 실패 또는 스킵 발생 | `{total, passed, failed, skipped}` | 실패를 고치고 스킵된 테스트를 활성화한다 |
| `minimum` | 통과 건수 미달 | `passed` | 필요한 테스트를 모두 실행한다 |
| `unexpected` | 추가 또는 반복 경로 | `path` | 지정한 경로만 한 번씩 수집한다 |
| `digest` | 정책이나 디스크와 해시 불일치 | `{recorded, current}` | 승인된 입력으로 다시 만들고 읽는다 |

## CLI · JSON

~~~sh
node bin/gate.js --help
node bin/gate.js /tmp/request.json
node bin/gate.js < /tmp/request.json
~~~

측정할 디렉터리에서 실행한다. 인자 생략이나 대시 하나는 표준 입력을 읽는다. 파일 인자는 요청 위치만 지정한다. CLI는 제출한 명령을 실행하지 않는다. UTF-8과 고유한 키를 쓴다. 아래 요청은 의도적으로 두 검증을 모두 비웠다.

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

| Exit | allow | 의미 |
| --- | --- | --- |
| 0 | true | 전체 충족 |
| 1 | false | 미충족, 차단 사유 또는 실패 |
| 2 | false | `invalid-json`, `invalid-input`, `read-error` |

도움말 외에는 표준 출력에 판정 하나를 쓴다. 각 사유에는 코드, 관찰값 또는 null, 선택적 체크 ID가 있다. 알 수 없는 필드는 오류다. 코드 목록은 [Code](index.d.ts).

### 증거 스키마

해당 타입의 필드는 모두 필수다. 명령만 있으면 입력 오류다. 실제 입력 생성 예시는 [request generator](examples/request.mjs).

| 범위 | 필드와 조건 |
| --- | --- |
| policy | 고정 task, 매번 새 run, 유닉스 밀리초 since, 양의 정수 minTests, 서로 다른 산출물 경로 한 개 이상. |
| blockers | 제어기가 제공하는 문자열 배열. 하나라도 남으면 종료를 막는다. |
| checks | 테스트 하나와 각 지정 경로당 파일 기록 하나가 필요하다. 추가 기록은 거부한다. |
| id, task, run | 영문, 숫자, 점, 밑줄, 하이픈 1~128자. 정책과 task, run이 일치해야 한다. 각 체크 ID는 고유하며 두 값과 달라야 한다. |
| start, end, observed | `since ≤ start ≤ end = observed ≤ now` · 음이 아닌 안전한 정수 밀리초. 파일 관찰은 테스트 종료 시점부터 가능하다. |
| before, after, status | 두 리비전 모두 현재 해시와 같아야 한다. passed만 통과하고 failed는 거부한다. |
| command, exit, output | 테스트 전용. 위의 정확한 명령, 0~255 정수, 러너 표준 출력 전체 문자열. |
| path, digest | 정책 산출물과 파일 기록. 슬래시로 나눈 상대 경로다. 각 부분은 영문, 숫자, 밑줄, 하이픈으로 시작하며 이후 점도 허용한다. 소문자 64자리 SHA-256이 정책, 디스크와 일치해야 한다. |

### 리비전의 의미

경로를 정렬해 두 번 순회하면서 경로, 모드, 크기, 파일 바이트를 대조한다. 무시 파일과 미추적 파일도 포함하며 최상위 .git만 제외한다. 관찰 중 inode와 변경 시각 등 메타데이터도 비교한다. 트리 내부 링크, 특수 파일, 잘못된 UTF-8 이름, 관측된 변경은 수집 오류다. 스캔당 최대 10,000개 파일과 64 MiB를 허용한다. 다른 디렉터리도 트리가 같으면 같은 해시가 나온다. 로그와 영수증은 외부에 둔다.

## 에이전트 루프와 CI

종료 요청이 오면 편집을 멈춘다. 제어기가 새 실행 ID와 기준 시각을 정하고 승인된 해시와 현재 차단 사유를 읽는다. 격리된 체크아웃에서 record를 실행하고 즉시 같은 트리에 assess를 적용한다. 예외도 종료를 막는다. 사유를 에이전트에 돌려주고 수정 후 새로 실행한다. 명시적 성공일 때만 종료한다. CI에서는 신뢰하는 검증기를 측정 대상 밖에 두고 요청을 CLI로 전달한다. pipefail로 생성 단계 실패도 전파하고 종료 코드 0만 허용한다.

## 보안과 한계

제어기가 정책과 증거를 관리한다. 에이전트가 직접 만든 요청을 받으면 안 된다. ID로 직접 재사용을 잡지만 검증 주체의 독립성까지 증명할 수 없다. 서명, 재사용 방지 DB, 자동 만료는 없다. 시계, 테스트, Node, 기록기를 신뢰한다. 테스트 코드는 임의 작업을 실행하거나 요약을 흉내 낼 수 있다. 기록기는 환경 변수 PATH만 넘기고 출력 스트림별 4 MiB 제한과 30초 후 종료 요청을 적용한다. 격리해서 실행한다. 관찰 사이에 바꿨다가 복원한 파일, 악의적인 동시 변경, 외부 모듈과 네트워크 상태는 보장 범위 밖이다. 중복 JSON 키는 마지막 값이 적용된다. 로그를 보호하고 입력 크기를 제한한다. [Security](SECURITY.md)

## 로컬 검증

Linux · Node v22.23.5 · npm 10.9.9에서 테스트 24개 모두 통과했다. 데모 결과는 위에 실었다. 테스트 한 건은 Git을 쓴다. 워크플로 YAML을 파싱하고 같은 명령인 `npm test`와 `npm run demo`를 로컬에서 실행했다. GitHub Actions에서는 아직 워크플로를 실행하지 않았다. Node 24, Windows, macOS, 실제 에이전트 연동은 미검증이다. [Changelog](CHANGELOG.md) · [MIT](LICENSE)
