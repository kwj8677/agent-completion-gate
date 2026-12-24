# Changelog

## v1.0.0

Initial release. A stop decision requires a passing Node suite,
fresh file readback for every expected digest and an empty blocker list.

- Record a fixed TAP run and compare byte snapshots before, after and at decision time.
- Inspect individual reasons in ESM or pipe JSON to the CLI. No npm dependencies.
- Local Linux check with Node v22.23.5 and npm 10.9.9 passed 24 tests.
  The offline demo allowed a valid run and denied missing evidence, an imitation command and a failed test.

Remote Actions, Node 24, macOS, Windows and live integrations are unverified.
Receipts require a trusted recorder. Forgery and hostile filesystem races are outside scope.
