import { readFileSync } from 'node:fs'

const manifest = JSON.parse(readFileSync('package.json', 'utf8'))
const tauri = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'))
const version = manifest.version
const releaseTag = process.argv[2]
const pattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/
const cargo = readFileSync('src-tauri/Cargo.toml', 'utf8').split(/^\[/m)[1] ?? ''
const locked =
  readFileSync('src-tauri/Cargo.lock', 'utf8')
    .split('[[package]]')
    .find((entry) => /^name = "req"$/m.test(entry)) ?? ''
const versionIn = (text) => /^version = "([^"]+)"$/m.exec(text)?.[1]
const changelog = readFileSync('CHANGELOG.md', 'utf8')

if (!pattern.test(version) || (releaseTag !== undefined && releaseTag !== `v${version}`))
  throw new Error('The tag must exactly match the version in package.json.')
if (versionIn(cargo) !== version || versionIn(locked) !== version)
  throw new Error('Cargo.toml and Cargo.lock must match package.json.')
if (
  tauri.version !== '../package.json' ||
  tauri.productName !== 'Req' ||
  tauri.identifier !== 'app.req.desktop'
)
  throw new Error('Req’s packaging configuration must reference the shared version and identity.')
for (const os of ['windows', 'macos', 'linux']) {
  const override = JSON.parse(readFileSync(`src-tauri/tauri.${os}.conf.json`, 'utf8'))
  if ('version' in override || 'identifier' in override || 'productName' in override)
    throw new Error(`The ${os} configuration must preserve the shared version and identity.`)
}
if (!changelog.split(/\r?\n/).some((line) => line === `## ${version}`))
  throw new Error('The changelog must have a heading for this version.')

console.log(`Verified Req ${version}`)
