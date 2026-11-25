import { editor } from 'monaco-editor/editor/editor.api'
// Register the standalone services used by the JSON contribution.
import 'monaco-editor/editor/common/services/treeViewsDndService'
import 'monaco-editor/editor/contrib/codelens/browser/codeLensCache'
import 'monaco-editor/editor/contrib/clipboard/browser/clipboard'
import 'monaco-editor/editor/contrib/inlayHints/browser/inlayHintsContribution'
import 'monaco-editor/editor/contrib/placeholderText/browser/placeholderText.contribution'
import 'monaco-editor/editor/contrib/suggest/browser/suggestMemory'
import 'monaco-editor/editor/contrib/toggleTabFocusMode/browser/toggleTabFocusMode'
import 'monaco-editor/platform/actionWidget/browser/actionWidget'
import 'monaco-editor/features/find/register'
import 'monaco-editor/languages/definitions/html/register'
import 'monaco-editor/languages/definitions/xml/register'
import { jsonDefaults } from 'monaco-editor/languages/features/json/register'
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker'
import JsonWorker from 'monaco-editor/language/json/json.worker.js?worker'
import { useEffect, useEffectEvent, useRef } from 'react'
import { usePreferences } from '../../stores/preferences'

self.MonacoEnvironment = {
  getWorker: (_id, label) => (label === 'json' ? new JsonWorker() : new EditorWorker()),
}

jsonDefaults.setDiagnosticsOptions({ validate: true, enableSchemaRequest: false })

function tokenColor(styles: CSSStyleDeclaration, token: string) {
  const color = styles.getPropertyValue(token).trim()
  return /^#[a-f\d]{3}$/i.test(color)
    ? color.replace(/[a-f\d]/gi, (digit) => digit.repeat(2))
    : color
}

type CodeEditorProps = {
  value: string
  language: 'json' | 'plaintext' | 'html' | 'xml'
  label: string
  onChange?: (value: string) => void
  placeholder?: string
  readOnly?: boolean
  wrap?: boolean
  findRequest?: number
}

export default function CodeEditor({
  value,
  language,
  label,
  onChange,
  placeholder = '',
  readOnly = false,
  wrap = true,
  findRequest = 0,
}: CodeEditorProps) {
  const element = useRef<HTMLDivElement>(null)
  const instanceRef = useRef<editor.IStandaloneCodeEditor>(null)
  const theme = usePreferences((state) => state.theme)
  const initial = useEffectEvent(() => ({ value, language, label, placeholder, readOnly, wrap }))
  const update = useEffectEvent((text: string) => {
    if (text !== value) onChange?.(text)
  })

  useEffect(() => {
    if (!element.current) return
    const current = initial()
    const model = editor.createModel(current.value, current.language)
    const instance = editor.create(element.current, {
      ariaLabel: current.label,
      automaticLayout: true,
      contextmenu: false,
      folding: false,
      fontSize: 12,
      lineHeight: 20,
      links: false,
      minimap: { enabled: false },
      model,
      padding: { top: 9, bottom: 9 },
      placeholder: current.placeholder,
      readOnly: current.readOnly,
      renderLineHighlight: 'none',
      scrollBeyondLastLine: false,
      tabSize: 2,
      wordWrap: current.wrap ? 'on' : 'off',
    })
    instanceRef.current = instance
    const change = model.onDidChangeContent(() => update(model.getValue()))

    return () => {
      change.dispose()
      instance.dispose()
      model.dispose()
      instanceRef.current = null
    }
  }, [])

  useEffect(() => {
    const model = instanceRef.current?.getModel()
    if (!model) return
    if (model.getLanguageId() !== language) editor.setModelLanguage(model, language)
    if (model.getValue() !== value) model.setValue(value)
  }, [language, value])

  useEffect(() => {
    instanceRef.current?.updateOptions({ wordWrap: wrap ? 'on' : 'off' })
  }, [wrap])

  useEffect(() => {
    if (findRequest) void instanceRef.current?.getAction('actions.find')?.run()
  }, [findRequest])

  useEffect(() => {
    const styles = getComputedStyle(document.documentElement)
    editor.defineTheme('req-editor', {
      base: theme === 'dark' ? 'vs-dark' : 'vs',
      inherit: true,
      rules: [],
      colors: {
        'editor.background': tokenColor(styles, '--surface'),
        'editorLineNumber.foreground': tokenColor(styles, '--quiet'),
      },
    })
    editor.setTheme('req-editor')
  }, [theme])

  return <div className="monaco-body" ref={element} />
}
