import { run } from '@tauri-apps/cli'

// Keep the Cargo separator inside the CLI's argument array across shells and package managers.
await run(['build', ...process.argv.slice(2), '--', '--locked'], 'node scripts/build-tauri.mjs')
