import { editor } from 'monaco-editor/editor/editor.api'
// Register services from the standalone editor that the JSON features use.
import 'monaco-editor/editor/common/services/treeViewsDndService'
import 'monaco-editor/editor/contrib/codelens/browser/codeLensCache'
import 'monaco-editor/editor/contrib/clipboard/browser/clipboard'
import 'monaco-editor/editor/contrib/inlayHints/browser/inlayHintsContribution'
import 'monaco-editor/editor/contrib/placeholderText/browser/placeholderText.contribution'
import 'monaco-editor/editor/contrib/suggest/browser/suggestMemory'
import 'monaco-editor/editor/contrib/toggleTabFocusMode/browser/toggleTabFocusMode'
import 'monaco-editor/platform/actionWidget/browser/actionWidget'
import { jsonDefaults } from 'monaco-editor/languages/features/json/register'
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker'
import JsonWorker from 'monaco-editor/language/json/json.worker.js?worker'
import { useEffect, useEffectEvent, useRef } from 'react'
import { usePreferences } from '../../stores/preferences'
import type { RequestBody } from './request'

self.MonacoEnvironment = {
  getWorker: (_id, label) => (label === 'json' ? new JsonWorker() : new EditorWorker()),
}

jsonDefaults.setDiagnosticsOptions({ validate: true, enableSchemaRequest: false })

const languages = { json: 'json', text: 'plaintext', none: 'plaintext' }

function tokenColor(styles: CSSStyleDeclaration, token: string) {
  const color = styles.getPropertyValue(token).trim()
  // Monaco's token theme requires full-length hexadecimal colors.
  return /^#[a-f\d]{3}$/i.test(color)
    ? color.replace(/[a-f\d]/gi, (digit) => digit.repeat(2))
    : color
}

export default function MonacoBody({
  body,
  onChange,
}: {
  body: RequestBody
  onChange: (content: string) => void
}) {
  const element = useRef<HTMLDivElement>(null)
  const modelRef = useRef<editor.ITextModel>(null)
  const theme = usePreferences((state) => state.theme)
  const initialBody = useEffectEvent(() => body)
  const update = useEffectEvent(onChange)

  useEffect(() => {
    if (!element.current) return

    const current = initialBody()
    const model = editor.createModel(current.content, languages[current.format])
    modelRef.current = model
    const instance = editor.create(element.current, {
      ariaLabel: 'Request body',
      automaticLayout: true,
      contextmenu: false,
      folding: false,
      fontSize: 12,
      lineHeight: 20,
      links: false,
      minimap: { enabled: false },
      model,
      padding: { top: 9, bottom: 9 },
      placeholder: 'Enter a request body',
      renderLineHighlight: 'none',
      scrollBeyondLastLine: false,
      tabSize: 2,
      wordWrap: 'on',
    })
    const change = model.onDidChangeContent(() => update(model.getValue()))

    return () => {
      change.dispose()
      instance.dispose()
      model.dispose()
      modelRef.current = null
    }
  }, [])

  useEffect(() => {
    const model = modelRef.current
    if (!model) return
    if (model.getLanguageId() !== languages[body.format])
      editor.setModelLanguage(model, languages[body.format])
    if (model.getValue() !== body.content) model.setValue(body.content)
  }, [body])

  useEffect(() => {
    const styles = getComputedStyle(document.documentElement)
    editor.defineTheme('req-body', {
      base: theme === 'dark' ? 'vs-dark' : 'vs',
      inherit: true,
      rules: [],
      colors: {
        'editor.background': tokenColor(styles, '--surface'),
        'editorLineNumber.foreground': tokenColor(styles, '--quiet'),
      },
    })
    editor.setTheme('req-body')
  }, [theme])

  return <div className="monaco-body" ref={element} />
}
