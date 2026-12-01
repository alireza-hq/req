import { useId, useRef, useState } from 'react'
import type { ComponentProps } from 'react'
import { variableExpressions, variablePrefix } from './template'
import type { VariableHint } from './template'

type Props = Omit<ComponentProps<'input'>, 'onChange' | 'value'> & {
  value: string
  onChange: (value: string) => void
  variables?: VariableHint[] | undefined
}

export function VariableInput({ value, onChange, variables, ref, ...props }: Props) {
  const id = useId()
  const input = useRef<HTMLInputElement | null>(null)
  const [caret, setCaret] = useState<number | null>(null)
  const [index, setIndex] = useState(0)
  const prefix = caret === null ? null : variablePrefix(value.slice(0, caret))
  const matches = prefix
    ? (variables ?? []).filter(({ name }) => name.startsWith(prefix[1] ?? '')).slice(0, 7)
    : []
  const selected = Math.min(index, matches.length - 1)
  const references = variables
    ? [...new Set([...variableExpressions(value)].map((match) => match[1] ?? ''))]
    : []
  const details = references.map((name) => {
    const hint = variables?.find((entry) => entry.name === name)
    return hint?.available ? `${name} from ${hint.source}` : `${name} is unresolved`
  })

  function choose(name: string) {
    if (caret === null || !prefix) return
    const tail = value.slice(caret).replace(/^[A-Za-z0-9_.-]*\s*\}\}/, '')
    const next = `${value.slice(0, prefix.index)}{{${name}}}${tail}`
    onChange(next)
    setCaret(null)
    requestAnimationFrame(() =>
      input.current?.setSelectionRange(
        prefix.index + name.length + 4,
        prefix.index + name.length + 4,
      ),
    )
  }

  return (
    <span
      className="template-input"
      data-variable-state={
        details.length
          ? details.some((detail) => detail.endsWith('is unresolved'))
            ? 'unresolved'
            : 'resolved'
          : undefined
      }
    >
      <input
        {...props}
        ref={(element) => {
          input.current = element
          if (typeof ref === 'function') ref(element)
          else if (ref) ref.current = element
        }}
        value={value}
        aria-describedby={details.length ? `${id}-variables` : props['aria-describedby']}
        aria-controls={matches.length ? id : undefined}
        aria-activedescendant={matches.length ? `${id}-${selected}` : undefined}
        onChange={(event) => {
          onChange(event.target.value)
          setCaret(event.target.selectionStart)
          setIndex(0)
        }}
        onBlur={(event) => {
          props.onBlur?.(event)
          setCaret(null)
        }}
        onFocus={(event) => {
          props.onFocus?.(event)
          setCaret(event.target.selectionStart)
        }}
        onKeyDown={(event) => {
          props.onKeyDown?.(event)
          if (!matches.length || event.ctrlKey || event.metaKey || event.altKey) return
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            setIndex(
              (selected + matches.length + (event.key === 'ArrowDown' ? 1 : -1)) % matches.length,
            )
          } else if (event.key === 'Enter' && matches[selected]) {
            event.preventDefault()
            choose(matches[selected].name)
          } else if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            setCaret(null)
          }
        }}
      />
      {details.length > 0 && (
        <span className="sr-only" id={`${id}-variables`}>
          {details.join('. ')}
        </span>
      )}
      {matches.length > 0 && (
        <span
          className="template-suggestions"
          role="listbox"
          id={id}
          aria-label="Variable suggestions"
        >
          {matches.map(({ name, source }, position) => (
            <button
              type="button"
              key={name}
              id={`${id}-${position}`}
              role="option"
              aria-selected={selected === position}
              tabIndex={-1}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(name)}
            >
              <code>{name}</code>
              <small>{source}</small>
            </button>
          ))}
        </span>
      )}
    </span>
  )
}
