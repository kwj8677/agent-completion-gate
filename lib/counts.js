export function counts(output, single = false) {
  const fields = ['tests', 'pass', 'fail', 'skipped']
  const groups = []
  let values = []
  for (const line of output.split(/\r?\n/)) {
    const match = /^(?:#|ℹ) (tests|pass|fail|skipped|cancelled|todo)\b(.*)$/.exec(line)
    if (!match) continue
    const [, key, raw] = match
    if (!/^ (0|[1-9]\d*)$/.test(raw) || !Number.isSafeInteger(Number(raw))) return null
    if (key === 'cancelled' || key === 'todo') {
      if (Number(raw)) return null
      continue
    }
    if (key !== fields[values.length]) return null
    values.push(Number(raw))
    if (values.length === fields.length) {
      const [total, passed, failed, skipped] = values
      if (!total || passed + failed + skipped !== total) return null
      groups.push({ total, passed, failed, skipped })
      values = []
    }
  }
  if (values.length || !groups.length || (single && groups.length !== 1)) return null
  return groups.find(g => g.failed) ?? groups.find(g => g.skipped) ??
    groups.reduce((a, b) => a.total >= b.total ? a : b)
}
