import { Copy } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/ui/Button'

export function CopyResponseButton({ text, label }: { text: string; label: string }) {
  const [result, setResult] = useState<'copied' | 'failed' | null>(null)

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setResult('copied')
    } catch {
      setResult('failed')
    }
  }

  return (
    <>
      <Button disabled={!text} onClick={() => void copy()}>
        <Copy aria-hidden="true" size={13} /> {label}
      </Button>
      <span className="copy-result" role="status">
        {result === 'copied' ? 'Copied' : result === 'failed' ? 'Clipboard unavailable' : ''}
      </span>
    </>
  )
}
