import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  createReadStream,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs'
import { basename, join } from 'node:path'

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const prefix = `req_${version}_`
const target = process.argv[2]
const manifest = {
  'windows-x64': { platform: 'win32', arch: 'x64', bundles: { nsis: '-setup.exe' } },
  'macos-arm64': { platform: 'darwin', arch: 'arm64', bundles: { dmg: '.dmg' } },
  'macos-x64': { platform: 'darwin', arch: 'x64', bundles: { dmg: '.dmg' } },
  'linux-x64': { platform: 'linux', arch: 'x64', bundles: { appimage: '.AppImage', deb: '.deb' } },
}
const settings = manifest[target]
if (!settings || settings.platform !== process.platform || settings.arch !== process.arch)
  throw new Error('Build each artifact on a matching native runner.')

const release = 'src-tauri/target/release'
const dist = 'release-artifacts'
const artifacts = []
mkdirSync(dist, { recursive: true })
function copy(source, name = basename(source)) {
  const destination = join(dist, name)
  copyFileSync(source, destination)
  artifacts.push(destination)
}

for (const [bundle, suffix] of Object.entries(settings.bundles)) {
  const path = join(release, 'bundle', bundle)
  const matches = readdirSync(path).filter(
    (file) => file.toLowerCase().startsWith(prefix) && file.endsWith(suffix),
  )
  if (matches.length !== 1) throw new Error(`Expected one ${bundle} bundle.`)
  copy(join(path, matches[0]))
}
if (process.platform === 'win32') {
  copy(join(release, 'req.exe'), `Req_${version}_x64_portable.exe`)
}
if (process.platform === 'darwin') {
  const output = join(dist, `Req_${version}_${process.arch}.app.zip`)
  execFileSync('ditto', [
    '-c',
    '-k',
    '--sequesterRsrc',
    '--keepParent',
    join(release, 'bundle', 'macos', 'Req.app'),
    output,
  ])
  artifacts.push(output)
}

const lines = []
for (const path of artifacts.sort()) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  lines.push(`${hash.digest('hex')}  ${basename(path)}`)
}
writeFileSync(join(dist, `SHA256SUMS-${target}.txt`), `${lines.join('\n')}\n`)
