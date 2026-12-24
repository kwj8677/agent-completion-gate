# Security policy

Report privately through the repository's security reporting feature if enabled.
Otherwise ask for a private channel in a public issue with no exploit details.
Include the version, platform, smallest synthetic workspace and expected verdict.
Remove credentials, real paths and raw production logs.

## Trust boundary for 1.0.x

Treat the policy, outstanding blockers, recorder, clock, runtime, test sources
and transport as trusted. Keep requests outside the measured tree. Protect them
like build logs. Output and reasons can include sensitive data.

Only run `record` in an isolated disposable environment. It executes workspace
code with the caller's privileges. A timeout is no substitute for process isolation.
The CLI only assesses evidence. Restrict its working directory and input size.
Use unique JSON keys. JSON parsing follows Node's last-key behavior.

Hashes detect differences between observations. They provide no authentication.
A writer can forge an entire request, fake runner output, restore bytes between
scans or race a filesystem lookup. Use an immutable checkout during assessment,
lock the final stop to that checkout and invalidate the run on further work.
Exclude untrusted changes to tests and policy through independent review.
