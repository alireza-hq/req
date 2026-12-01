import { Moon, Sun } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { isApplePlatform } from '../../lib/platform'
import { shortcutReference } from '../../lib/shortcuts'
import { usePreferences } from '../../stores/preferences'
import { ExecutionFields } from '../requests/ExecutionFields'

const isWindows = navigator.platform.startsWith('Win')
const database = isWindows
  ? '%LOCALAPPDATA%\\app.req.desktop\\req.sqlite3'
  : isApplePlatform
    ? '~/Library/Application Support/app.req.desktop/req.sqlite3'
    : '${XDG_DATA_HOME:-~/.local/share}/app.req.desktop/req.sqlite3'
const credentialStore = isWindows
  ? 'Windows Credential Manager'
  : isApplePlatform
    ? 'macOS Keychain'
    : 'your desktop Secret Service'

export function SettingsPanel() {
  const theme = usePreferences((state) => state.theme)
  const setTheme = usePreferences((state) => state.setTheme)
  const execution = usePreferences((state) => state.execution)
  const setExecution = usePreferences((state) => state.setExecution)

  return (
    <>
      <div className="sidebar-heading">
        <h2 id="sidebar-heading" tabIndex={-1}>
          Settings
        </h2>
      </div>
      <div className="settings-panel">
        <section aria-labelledby="theme-heading">
          <h3 id="theme-heading">Appearance</h3>
          <div aria-label="Theme" className="theme-options" role="group">
            <Button aria-pressed={theme === 'dark'} onClick={() => setTheme('dark')}>
              <Moon aria-hidden="true" size={14} /> Dark
            </Button>
            <Button aria-pressed={theme === 'light'} onClick={() => setTheme('light')}>
              <Sun aria-hidden="true" size={14} /> Light
            </Button>
          </div>
        </section>
        <section aria-labelledby="execution-heading">
          <h3 id="execution-heading">HTTP execution</h3>
          <ExecutionFields onChange={setExecution} settings={execution} />
          <p className="execution-note">TLS verification is enabled.</p>
        </section>
        <section aria-labelledby="privacy-heading">
          <h3 id="privacy-heading">Privacy and storage</h3>
          <p>Req saves workspaces and sanitized request history in a local SQLite database.</p>
          <code className="settings-path">{database}</code>
          <p>
            Opted-in secrets use {credentialStore}. Session-only values and response bodies stay in
            memory.
          </p>
        </section>
        <section aria-labelledby="shortcuts-heading">
          <h3 id="shortcuts-heading">Keyboard shortcuts</h3>
          <dl className="shortcut-list">
            {shortcutReference.map(({ label, keys }) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>
                  <kbd>{keys}</kbd>
                </dd>
              </div>
            ))}
          </dl>
        </section>
        <section aria-labelledby="about-heading">
          <h3 id="about-heading">About Req</h3>
          <div className="settings-brand">
            <img src="/brand/req-mark.svg" width={32} height={32} alt="" />
            <strong>
              Req <span>v{__REQ_VERSION__}</span>
            </strong>
          </div>
          <p>A fast, local-first, open-source API client.</p>
          <p>
            Licensed under the MIT License. Built with Tauri, React, Monaco Editor, and SQLite.
            Icons by Lucide.
          </p>
        </section>
      </div>
    </>
  )
}
