import { editor, languages, MarkerSeverity, Range } from 'monaco-editor/editor/editor.api'
// Register the standalone services used by the JSON contribution.
import 'monaco-editor/editor/common/services/treeViewsDndService'
import 'monaco-editor/editor/contrib/codelens/browser/codeLensCache'
import 'monaco-editor/editor/contrib/clipboard/browser/clipboard'
import 'monaco-editor/editor/contrib/inlayHints/browser/inlayHintsContribution'
import 'monaco-editor/editor/contrib/placeholderText/browser/placeholderText.contribution'
import 'monaco-editor/editor/contrib/suggest/browser/suggestController'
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
import { variableExpressions, variablePrefix } from '../../features/environments/template'
import type { VariableHint } from '../../features/environments/template'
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
  variables?: VariableHint[] | undefined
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
  variables,
}: CodeEditorProps) {
  const element = useRef<HTMLDivElement>(null)
  const instanceRef = useRef<editor.IStandaloneCodeEditor>(null)
  const modelValue = useRef('')
  const theme = usePreferences((state) => state.theme)
  const initial = useEffectEvent(() => ({ value, language, label, placeholder, readOnly, wrap }))
  const update = useEffectEvent((text: string) => {
    if (text !== value) onChange?.(text)
  })

  useEffect(() => {
    if (!element.current) return
    const current = initial()
    const model = editor.createModel(current.value, current.language)
    modelValue.current = current.value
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
    const change = current.readOnly
      ? undefined
      : model.onDidChangeContent(() => {
          modelValue.current = model.getValue()
          update(modelValue.current)
        })

    return () => {
      change?.dispose()
      instance.dispose()
      model.dispose()
      modelValue.current = ''
      instanceRef.current = null
    }
  }, [])

  useEffect(() => {
    const model = instanceRef.current?.getModel()
    if (!model) return
    if (model.getLanguageId() !== language) editor.setModelLanguage(model, language)
    if (modelValue.current !== value) {
      modelValue.current = value
      model.setValue(value)
    }
  }, [language, value])

  useEffect(() => {
    instanceRef.current?.updateOptions({ wordWrap: wrap ? 'on' : 'off' })
  }, [wrap])

  useEffect(() => {
    if (findRequest) void instanceRef.current?.getAction('actions.find')?.run()
  }, [findRequest])

  useEffect(() => {
    const instance = instanceRef.current
    const model = instance?.getModel()
    if (!instance || !model || !variables || readOnly) return
    const byName = new Map(variables.map((variable) => [variable.name, variable]))
    const decorations = instance.createDecorationsCollection()
    function highlight() {
      if (!model) return
      const ranges = [...variableExpressions(model.getValue())].map((match) => {
        const start = model.getPositionAt(match.index)
        const end = model.getPositionAt(match.index + match[0].length)
        const range = Range.fromPositions(start, end)
        const name = match[1] ?? ''
        return { range, name, available: byName.get(name)?.available ?? false }
      })
      decorations.set(
        ranges.map(({ range, available }) => ({
          range,
          options: { inlineClassName: available ? 'variable-token' : 'variable-token-missing' },
        })),
      )
      editor.setModelMarkers(
        model,
        'req-variables',
        ranges
          .filter(({ available }) => !available)
          .map(({ range, name }) => ({
            ...range,
            message: `Unresolved variable ${name}`,
            severity: MarkerSeverity.Warning,
          })),
      )
    }
    highlight()
    const updated = model.onDidChangeContent(highlight)
    const completion = languages.registerCompletionItemProvider(language, {
      triggerCharacters: ['{'],
      provideCompletionItems(candidate, position) {
        if (candidate !== model) return { suggestions: [] }
        const line = candidate.getLineContent(position.lineNumber)
        const prefix = variablePrefix(line.slice(0, position.column - 1))
        if (!prefix) return { suggestions: [] }
        const suffix = /^[A-Za-z0-9_.-]*\s*\}\}/.exec(line.slice(position.column - 1))
        const range = new Range(
          position.lineNumber,
          prefix.index + 1,
          position.lineNumber,
          position.column + (suffix?.[0].length ?? 0),
        )
        return {
          suggestions: variables
            .filter(({ name }) => name.startsWith(prefix[1] ?? ''))
            .map(({ name, source }) => ({
              label: name,
              detail: source,
              filterText: `${prefix[0].slice(0, prefix[0].length - (prefix[1]?.length ?? 0))}${name}`,
              kind: languages.CompletionItemKind.Variable,
              insertText: `{{${name}}}`,
              range,
            })),
        }
      },
    })
    return () => {
      updated.dispose()
      completion.dispose()
      decorations.clear()
      if (!model.isDisposed()) editor.setModelMarkers(model, 'req-variables', [])
    }
  }, [language, readOnly, variables])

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
