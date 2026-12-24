import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { join, sep } from 'node:path'

export function sha256(data) {
  return createHash('sha256').update(data).digest('hex')
}

function metadata(path) {
  const s = lstatSync(path, { bigint: true })
  if (!s.isDirectory() && !s.isFile()) throw Error('unsupported-entry')
  return [s.dev, s.ino, s.mode, s.size, s.mtimeNs, s.ctimeNs].join(':')
}

// Compare metadata for stability, but keep machine-specific IDs out of the digest.
function scan(root) {
  const hash = createHash('sha256')
  const entries = new Map()
  const files = new Map()
  let bytes = 0

  function visit(name) {
    const path = join(root, name)
    const stamp = metadata(path)
    entries.set(name, stamp)
    const stat = lstatSync(path)
    hash.update(JSON.stringify([name, stat.mode, stat.isFile() ? stat.size : 0]))
    if (stat.isDirectory()) {
      for (const child of readdirSync(path, { encoding: 'buffer' }).sort(Buffer.compare)) {
        if (!name && child.equals(Buffer.from('.git'))) continue
        const part = new TextDecoder('utf8', { fatal: true, ignoreBOM: true }).decode(child)
        visit(name ? name + '/' + part : part)
      }
    } else {
      bytes += stat.size
      if (!stat.isFile() || bytes > 64 * 1024 ** 2 || files.size >= 10000) throw Error('scan-limit')
      const data = readFileSync(path)
      if (data.length !== stat.size) throw Error('unstable')
      files.set(name, sha256(data))
      hash.update(files.get(name))
    }
    if (stamp !== metadata(path)) throw Error('unstable')
  }

  visit('')
  return { digest: hash.digest('hex'), entries, files }
}

export function inspect(root, between) {
  // A trailing separator makes lstat follow the final directory link.
  let end = root.length
  while (end > 1 && root[end - 1] === sep) end--
  const entry = lstatSync(root.slice(0, end))
  if (!entry.isDirectory() || entry.isSymbolicLink()) throw Error('invalid-root')
  const path = realpathSync(root)
  if (!lstatSync(path).isDirectory()) throw Error('invalid-root')
  const first = scan(path)
  between?.()
  const last = scan(path)
  if (first.digest !== last.digest || realpathSync(root) !== path) throw Error('unstable')
  for (const [name, stamp] of first.entries) {
    if (last.entries.get(name) !== stamp) throw Error('unstable')
  }
  return last
}

export function snapshot(root, between) {
  return inspect(root, between).digest
}
