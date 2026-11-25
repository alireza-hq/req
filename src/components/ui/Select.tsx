import { ChevronDown } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'

type SelectProps = ComponentProps<'select'> & {
  leading?: ReactNode
  'data-method'?: string
}

export function Select({ leading, className = '', 'data-method': method, ...props }: SelectProps) {
  return (
    <span className={`select-control ${className}`} data-method={method}>
      {leading && <span className="select-leading">{leading}</span>}
      <select className="field" {...props} />
      <ChevronDown aria-hidden="true" className="select-chevron" size={13} />
    </span>
  )
}
