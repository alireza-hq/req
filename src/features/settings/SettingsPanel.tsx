import { Moon, Sun } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { modifierLabel, shortcutUsesShift } from '../../lib/platform'
import { usePreferences } from '../../stores/preferences'
import { ExecutionFields } from '../requests/ExecutionFields'

export const shortcuts = {
  t: 'New request',
  w: 'Close request',
  s: 'Save in this session',
  k: 'Filter collections',
  enter: 'Send request',
}

export function SettingsPanel() {
  const theme = usePreferences((state) => state.theme)
  const setTheme = usePreferences((state) => state.setTheme)
  const execution = usePreferences((state) => state.execution)
  const setExecution = usePreferences((state) => state.setExecution)

  return (
    <>
      <div className="sidebar-heading">
        <h2 id="sidebar-heading">Settings</h2>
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
          <h3 id="execution-heading">Request defaults</h3>
          <ExecutionFields onChange={setExecution} settings={execution} />
          <p className="execution-note">TLS verification is enabled.</p>
        </section>
        <section aria-labelledby="shortcuts-heading">
          <h3 id="shortcuts-heading">Keyboard shortcuts</h3>
          <dl className="shortcut-list">
            {Object.entries(shortcuts).map(([key, action]) => (
              <div key={key}>
                <dt>{action}</dt>
                <dd>
                  <kbd>
                    {modifierLabel}
                    {shortcutUsesShift(key) ? ' Shift' : ''}{' '}
                    {key === 'enter' ? 'Enter' : key.toUpperCase()}
                  </kbd>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </>
  )
}
