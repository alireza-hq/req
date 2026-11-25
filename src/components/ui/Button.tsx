import type { ComponentProps } from 'react'

type ButtonProps = ComponentProps<'button'> & {
  variant?: 'primary' | 'danger'
}

export function Button({ className = '', variant, type = 'button', ...props }: ButtonProps) {
  return <button className={`control ${className}`} data-variant={variant} type={type} {...props} />
}

type IconButtonProps = ComponentProps<'button'> & { label: string }

export function IconButton({ className = '', label, type = 'button', ...props }: IconButtonProps) {
  return (
    <button
      aria-label={label}
      className={`icon-button ${className}`}
      title={label}
      type={type}
      {...props}
    />
  )
}
