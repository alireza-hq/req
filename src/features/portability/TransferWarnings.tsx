import { warningText } from './api'

export function TransferWarnings({ codes }: { codes: string[] }) {
  if (!codes.length) return null
  return (
    <ul className="transfer-warnings" aria-label="Compatibility and privacy warnings">
      {codes.map((code) => (
        <li key={code}>{warningText(code)}</li>
      ))}
    </ul>
  )
}
