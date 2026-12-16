import { useId, type ComponentProps } from 'react'

export interface InputProps extends ComponentProps<'input'> {
  label: string
  error?: string
  hint?: string
}

/** Labelled text input with an accessible error message. Works with react-hook-form's register(). */
export function Input({ label, error, hint, id, className = '', ...rest }: InputProps) {
  const autoId = useId()
  const inputId = id ?? autoId
  const errorId = `${inputId}-error`
  const hintId = `${inputId}-hint`
  const describedBy = [error ? errorId : null, hint ? hintId : null].filter(Boolean).join(' ')

  return (
    <div className="space-y-1">
      <label htmlFor={inputId} className="block text-sm font-medium text-foreground">
        {label}
      </label>
      <input
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        className={`block w-full rounded-md border bg-card px-3 py-2 text-sm text-foreground shadow-sm placeholder:text-muted-foreground disabled:bg-muted ${error ? 'border-red-500' : 'border-input'} ${className}`}
        {...rest}
      />
      {hint && !error && (
        <p id={hintId} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  )
}
