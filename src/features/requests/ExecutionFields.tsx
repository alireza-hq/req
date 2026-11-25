import { useId, useState } from 'react'
import { MAX_REDIRECTS, MAX_TIMEOUT_SECONDS } from './execution-settings'
import type { ExecutionSettings } from './execution-settings'

function NumberSetting({
  label,
  value,
  min,
  max,
  step,
  disabled,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  disabled?: boolean
  onChange: (value: number) => void
}) {
  const id = useId()
  const [invalid, setInvalid] = useState<string | null>(null)

  return (
    <div className="execution-number">
      <label htmlFor={id}>{label}</label>
      <input
        aria-describedby={invalid !== null ? `${id}-error` : undefined}
        aria-invalid={invalid !== null}
        className="field"
        disabled={disabled}
        id={id}
        max={max}
        min={min}
        onChange={({ currentTarget }) => {
          if (!currentTarget.validity.valid) {
            setInvalid(currentTarget.value)
            return
          }
          setInvalid(null)
          onChange(currentTarget.valueAsNumber)
        }}
        required
        step={step}
        type="number"
        value={invalid ?? value}
      />
      {invalid !== null && (
        <p className="execution-field-error" id={`${id}-error`}>
          Enter {min} to {max}. The previous value is still in use.
        </p>
      )}
    </div>
  )
}

export function ExecutionFields({
  settings,
  onChange,
}: {
  settings: ExecutionSettings
  onChange: (settings: ExecutionSettings) => void
}) {
  return (
    <div className="execution-fields">
      <NumberSetting
        label="Timeout (seconds)"
        max={MAX_TIMEOUT_SECONDS}
        min={0.001}
        onChange={(seconds) => onChange({ ...settings, timeoutMs: Math.round(seconds * 1000) })}
        step={0.001}
        value={settings.timeoutMs / 1000}
      />
      <label className="execution-toggle">
        <input
          checked={settings.followRedirects}
          className="row-checkbox"
          onChange={(event) => onChange({ ...settings, followRedirects: event.target.checked })}
          type="checkbox"
        />
        Follow redirects
      </label>
      <NumberSetting
        disabled={!settings.followRedirects}
        label="Maximum redirects"
        max={MAX_REDIRECTS}
        min={0}
        onChange={(maxRedirects) => onChange({ ...settings, maxRedirects })}
        step={1}
        value={settings.maxRedirects}
      />
    </div>
  )
}
