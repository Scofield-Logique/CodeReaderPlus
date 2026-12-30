/**
 * dsh-pick-language — browser half.
 *
 * Registers one document preview that DSH's file viewer can select, plus one
 * header control that changes the language the preview highlights with. The
 * control exists because the built-in code preview derives its language from
 * the file name alone (`languageForPath`), which leaves compound names such as
 * `init.lua.txt` to the plain-text viewer; here the language is
 * *chosen* and remembered per suffix.
 *
 * Everything rides public extension points: `documentPreviews.register`, the
 * keyed slots `sidebar.right.tab.document` (the body) and
 * `sidebar.right.tab.document.action` (the header control). No DSH package is
 * modified, and the built-in viewer stays one menu pick away.
 */
window.__ModuleLoader__.load({
  id: 'dsh-pick-language',
  factory(require) {
    const React = require('react')

    /** Locale namespace owned by this plugin. */
    const NS = 'sidebarPickLanguage'
    /** Keyed-slot key and preview id: the body and the header control must share it. */
    const PREVIEW_ID = 'dsh-pick-language/preview'
    /** Host-provided boot value (see index.js). */
    const CONFIG_GLOBAL = '__DSH_PICK_LANGUAGE__'
    /** localStorage key holding the per-suffix overrides. */
    const STORAGE_KEY = 'dsh-pick-language/v1'
    /** Fallback config when the Host half did not publish one. */
    const FALLBACK_CONFIG = { extensions: ['lua.txt'], languages: { 'lua.txt': 'lua' }, allCodeFiles: false }
    /** Effective config for this plugin instance; replaced in `apply`. */
    let DEFAULTS = FALLBACK_CONFIG

    const DICTS = {
      zh: {
        viewerTitle: '代码阅读增强',
        ideLabel: '默认 IDE',
        ideHint: '右键点击对话中的文件引用，在所选 IDE 中打开。更改立即生效。',
        ideAuto: '自动（{editor}）',
        ideLoading: '正在检测本机编辑器…',
        ideNone: '未检测到可用的 VS Code 或 Cursor。请确认当前 DSH 环境支持打开本机应用，且编辑器已安装在常用目录。',
        ideError: '无法获取编辑器列表。',
        ideMissing: '未检测到 {editor}。请改选其他编辑器或选择“自动”。',
        ideUnavailable: '未检测到 {editor}。请在「代码阅读增强」的设置页重新检测或更换默认 IDE。',
        ideTemporary: '无法保存偏好，本次选择仅在当前页面有效。',
        ideRescan: '重新检测',
        openEditor: '在 {editor} 中打开',
        ideLine: ' · 第 {n} 行',
        fileMissing: '文件不存在或已无法访问，请检查引用路径。',
        localOnly: '只能在 IDE 中打开当前会话本地工作区内的文件。',
        retryOpen: '未能连接代码阅读增强，请刷新页面后重试。',
        openFailed: '无法在 {editor} 中打开文件，请检查编辑器或换用其他 IDE。',
        pickerLabel: '选择语法高亮语言',
        memory: '按后缀记忆',
        auto: '自动（按文件后缀）',
        plain: '纯文本',
      },
      en: {
        viewerTitle: 'Code Reader Plus',
        ideLabel: 'Default IDE',
        ideHint: 'Right-click a file link in chat to open it in this IDE. Changes take effect immediately.',
        ideAuto: 'Automatic ({editor})',
        ideLoading: 'Checking for installed editors…',
        ideNone: 'No available installation of VS Code or Cursor was found. Check that this DSH environment supports opening local apps and that the editor is installed in a standard location.',
        ideError: 'Could not load the list of editors.',
        ideMissing: '{editor} is unavailable. Choose another editor or select Automatic.',
        ideUnavailable: '{editor} is unavailable. Check again or choose another default IDE in Code Reader Plus settings.',
        ideTemporary: 'Could not save this choice. It applies only to this page.',
        ideRescan: 'Check again',
        openEditor: 'Open in {editor}',
        ideLine: ' · Line {n}',
        fileMissing: 'File not found or inaccessible. Check the reference path.',
        localOnly: 'Only files in the local session workspace can open in an IDE.',
        retryOpen: 'Could not reach Code Reader Plus. Refresh the page and try again.',
        openFailed: 'Could not open the file in {editor}. Check the installation or choose another IDE.',
        pickerLabel: 'Highlight language',
        memory: 'remembered per suffix',
        auto: 'Auto (by file suffix)',
        plain: 'Plain text',
      },
    }

    const LANGUAGES = [
      ['lua', 'Lua', 'lua'],
      ['typescript', 'TypeScript', 'ts', 'mts', 'cts'],
      ['tsx', 'TSX', 'tsx'],
      ['javascript', 'JavaScript', 'js', 'mjs', 'cjs'],
      ['jsx', 'JSX', 'jsx'],
      ['python', 'Python', 'py', 'pyw', 'pyi'],
      ['json', 'JSON', 'json', 'jsonc', 'jsonl', 'ndjson', 'ipynb'],
      ['http', 'HTTP', 'http'],
      ['shellscript', 'Shell / Bash', 'sh', 'bash', 'zsh'],
      ['yaml', 'YAML', 'yaml', 'yml'],
      ['toml', 'TOML', 'toml'],
      ['markdown', 'Markdown', 'md', 'markdown'],
      ['html', 'HTML', 'html', 'htm', 'xhtml'],
      ['css', 'CSS', 'css'],
      ['sql', 'SQL', 'sql'],
      ['c', 'C', 'c', 'h'],
      ['cpp', 'C++', 'cc', 'cpp', 'cxx', 'hh', 'hpp', 'hxx'],
      ['csharp', 'C#', 'cs'],
      ['java', 'Java', 'java'],
      ['go', 'Go', 'go'],
      ['rust', 'Rust', 'rs'],
      ['php', 'PHP', 'php'],
      ['ruby', 'Ruby', 'rb', 'rake', 'gemspec'],
      ['kotlin', 'Kotlin', 'kt', 'kts'],
      ['swift', 'Swift', 'swift'],
      ['xml', 'XML', 'xml', 'xsd', 'xsl', 'xslt', 'plist', 'svg'],
      ['ini', 'INI / Properties', 'ini', 'conf', 'cfg', 'properties'],
      ['diff', 'Diff', 'diff', 'patch'],
      ['cmake', 'CMake', 'cmake'],
      ['proto', 'Protocol Buffers', 'proto'],
      ['powershell', 'PowerShell', 'ps1', 'psm1', 'psd1'],
      ['latex', 'LaTeX', 'tex', 'sty', 'cls'],
      ['r', 'R', 'r'],
      ['julia', 'Julia', 'jl'],
      ['dart', 'Dart', 'dart'],
      ['scala', 'Scala', 'scala'],
      ['clojure', 'Clojure', 'clj', 'cljs', 'edn'],
      ['erlang', 'Erlang', 'erl', 'hrl'],
      ['haskell', 'Haskell', 'hs'],
      ['fsharp', 'F#', 'fs', 'fsi', 'fsx'],
      ['vb', 'Visual Basic', 'vb'],
      ['perl', 'Perl', 'pl', 'pm'],
      ['verilog', 'Verilog', 'v'],
      ['system-verilog', 'SystemVerilog', 'sv', 'svh'],
      ['vue', 'Vue', 'vue'],
      ['groovy', 'Groovy', 'gradle', 'groovy'],
      ['scss', 'SCSS', 'scss'],
      ['less', 'Less', 'less'],
    ].map(([id, label, ...extensions]) => ({ id, label, extensions }))

    const byId = new Map(LANGUAGES.map(language => [language.id, language]))
    const byExtension = new Map(LANGUAGES.flatMap(language =>
      language.extensions.map(extension => [extension, language])))

    /**
     * Suffixes that a richer built-in preview owns (markdown, html, excel).
     * Broad mode leaves them alone so switching it on never turns rendered
     * documents into raw code.
     */
    const RICH_PREVIEW_SUFFIXES = new Set(['md', 'markdown', 'mdx', 'html', 'htm', 'svg', 'csv', 'tsv'])

    /** Styles, scoped to this plugin's classes; only theme tokens are used. */
    const STYLES = `
.dshPickLanguage_select{height:28px;min-width:0;max-width:150px;padding:0 4px;cursor:pointer;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;text-overflow:ellipsis;background:transparent;border:1px solid var(--dsw-alias-border-l1);border-radius:6px}
.dshPickLanguage_select option{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1)}
.dshPickLanguage_select:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.dshCodeReader_ide{display:flex;align-items:center;flex-wrap:wrap;gap:12px 24px;padding:16px;border:0.5px solid var(--dsw-alias-settings-card-stroke);border-radius:var(--dsw-radius-xl);background:var(--dsw-alias-settings-card-fill);color:var(--dsw-alias-label-primary)}
.dshCodeReader_description{display:flex;flex-direction:column;gap:4px;flex:1 1 240px;min-width:0;font-size:13px;line-height:1.5;color:var(--dsw-alias-label-secondary)}
.dshCodeReader_description strong{color:var(--dsw-alias-label-primary);font-size:14px;font-weight:500}
.dshCodeReader_ide :is(select,button){height:34px;max-width:100%;padding:0 10px;font:inherit;font-size:13px;cursor:pointer;color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-layer-1)}
.dshCodeReader_ide select{width:180px}
`

    // ---------------------------------------------------------------- config

    /**
     * Read the Host-published boot value.
     * @returns the raw config object, or undefined when the Host half is absent.
     */
    function readHostConfig() {
      try {
        return window[CONFIG_GLOBAL]
      } catch (error) {
        return undefined
      }
    }

    /**
     * Normalize one suffix (lowercase, no leading dot).
     * @param value - candidate suffix.
     * @returns the suffix, or undefined when empty.
     */
    function normalizeSuffix(value) {
      if (typeof value !== 'string') return undefined
      const suffix = value.trim().toLowerCase().replace(/^\.+/u, '')
      return suffix === '' ? undefined : suffix
    }

    /**
     * Project a raw config onto the shape this half uses.
     * @param input - Host-published config (may be undefined).
     * @returns the effective config.
     */
    function normalizeConfig(input) {
      const raw = input !== null && typeof input === 'object' ? input : {}
      const listed = Array.isArray(raw.extensions) ? raw.extensions : FALLBACK_CONFIG.extensions
      const extensions = []
      for (const value of listed) {
        const suffix = normalizeSuffix(value)
        if (suffix !== undefined && !extensions.includes(suffix)) extensions.push(suffix)
      }
      const languages = {}
      const source = raw.languages !== null && typeof raw.languages === 'object' && !Array.isArray(raw.languages)
        ? raw.languages
        : FALLBACK_CONFIG.languages
      for (const [key, value] of Object.entries(source)) {
        const suffix = normalizeSuffix(key)
        const language = typeof value === 'string' ? value.trim().toLowerCase() : ''
        if (suffix !== undefined && language !== '') languages[suffix] = language
      }
      return {
        extensions: extensions.length > 0 ? extensions : FALLBACK_CONFIG.extensions.slice(),
        languages: Object.keys(languages).length > 0 ? languages : { ...FALLBACK_CONFIG.languages },
        allCodeFiles: raw.allCodeFiles === true,
      }
    }

    /**
     * The suffixes this preview claims: the configured ones, plus (in broad
     * mode) every suffix the built-in code viewer already highlights, so the
     * picker is available on those files too.
     * @param config - effective config.
     * @returns suffixes, longest first so a compound match wins.
     */
    function claimSuffixes(config, previews) {
      const suffixes = new Set(config.extensions)
      if (config.allCodeFiles) {
        const code = previews.getSnapshot().find(entry => entry.id === '@deepseek-ai/dsh-client-ui-sidebar-documentpreview/code')
        for (const suffix of code?.extensions ?? byExtension.keys()) {
          if (!RICH_PREVIEW_SUFFIXES.has(suffix)) suffixes.add(suffix)
        }
      }
      return [...suffixes].sort((left, right) => right.length - left.length)
    }

    // ---------------------------------------------------------------- addresses

    /**
     * Read the file path out of a `dsh-resource://file/…` address, inlined from
     * `dsh-util-workspace-path` (not a platform seed word, so it cannot be
     * required here).
     * @param address - resource address.
     * @returns the path, or undefined when the address is not a file address.
     */
    function filePathOf(address) {
      if (typeof address !== 'string' || !address.startsWith('dsh-resource://file/')) return undefined
      try {
        const end = address.search(/[?#]/u)
        const rest = address.slice('dsh-resource://file/'.length, end === -1 ? undefined : end).split('/')
        const [scope, ...parts] = rest
        if (scope === 'session') {
          return parts.length > 1 ? parts.slice(1).map(decodeURIComponent).join('/') : undefined
        }
        if (scope === 'absolute') {
          const unc = parts[0] === '' && parts.length > 1
          const segments = (unc ? parts.slice(1) : parts).map(decodeURIComponent)
          if (segments.length === 0 || segments[0] === '') return undefined
          if (unc) return `//${segments.join('/')}`
          return /^[A-Za-z]:$/u.test(segments[0]) ? segments.join('/') : `/${segments.join('/')}`
        }
        return undefined
      } catch (error) {
        return undefined
      }
    }

    /**
     * File name of a path, lowercased.
     * @param path - file path.
     * @returns the file name.
     */
    function fileNameOf(path) {
      if (typeof path !== 'string' || path === '') return ''
      const index = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
      return path.slice(index + 1).toLowerCase()
    }

    /**
     * The remembered-choice key for a path: the longest configured suffix the
     * file ends with (`lua.txt` for `init.lua.txt`), else its last extension,
     * else `*`.
     * @param path - file path.
     * @param suffixes - claimed suffixes, longest first.
     * @returns the key.
     */
    function suffixKeyOf(path, suffixes) {
      const name = fileNameOf(path)
      if (name === '') return '*'
      for (const suffix of suffixes) {
        if (name.endsWith(`.${suffix}`)) return suffix
      }
      const dot = name.lastIndexOf('.')
      return dot === -1 ? '*' : name.slice(dot + 1)
    }

    // ---------------------------------------------------------------- choices

    /** Resolved language for one file: the choice, the configured default, or the name-derived one. */
    function resolveLanguage(choice, path, suffix) {
      const id = choice ?? DEFAULTS.languages[suffix]
      if (id !== undefined) return byId.get(id)
      return byExtension.get(fileNameOf(path).split('.').pop())
    }

    // ---------------------------------------------------------------- store

    /**
     * Per-suffix remembered choices, persisted to localStorage and observable
     * from React through `useSyncExternalStore`. Lives outside React so the
     * header control and the body stay in sync while a file is open.
     */
    const store = (() => {
      let choices = {}
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY)
        const parsed = raw === null ? {} : JSON.parse(raw)
        if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
          for (const [key, value] of Object.entries(parsed)) {
            if (typeof value === 'string' && value !== '') choices[key] = value
          }
        }
      } catch (error) {
        choices = {}
      }
      const listeners = new Set()
      const notify = () => {
        for (const listener of listeners) listener()
      }
      const persist = () => {
        try {
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify(choices))
        } catch (error) {
          // A full or disabled storage keeps the in-memory choice for this page.
        }
      }
      return {
        /**
         * @param key - suffix key.
         * @returns the remembered language, or undefined.
         */
        get(key) {
          const value = choices[key]
          return typeof value === 'string' ? value : undefined
        },
        /**
         * @param key - suffix key.
         * @param value - chosen language.
         */
        set(key, value) {
          if (choices[key] === value) return
          choices[key] = value
          persist()
          notify()
        },
        /**
         * @param key - suffix key.
         */
        clear(key) {
          if (!(key in choices)) return
          delete choices[key]
          persist()
          notify()
        },
        /**
         * @param listener - change callback.
         * @returns unsubscribe.
         */
        subscribe(listener) {
          listeners.add(listener)
          return () => {
            listeners.delete(listener)
          }
        },
      }
    })()

    /**
     * Subscribe a component to one remembered choice.
     * @param key - suffix key.
     * @returns the remembered language, or undefined.
     */
    function useChoice(key) {
      return React.useSyncExternalStore(store.subscribe, () => store.get(key))
    }

    /** @returns whether the interface should fall back to Chinese copy. */
    function prefersChinese() {
      try {
        const lang = document.documentElement?.lang || navigator.language || ''
        return /^zh/iu.test(lang)
      } catch (error) {
        return true
      }
    }

    /**
     * Build a translate function from the slot-injected `t`, falling back to
     * this plugin's own dictionaries when it is missing.
     * @param t - namespace translate function (may be undefined).
     * @returns the translate function.
     */
    function makeTranslate(t) {
      return key => {
        if (typeof t === 'function') {
          try {
            const value = t(key)
            if (typeof value === 'string' && value !== '' && value !== key) return value
          } catch (error) {
            // Fall through to the local dictionary.
          }
        }
        return (prefersChinese() ? DICTS.zh : DICTS.en)[key] ?? key
      }
    }

    // ---------------------------------------------------------------- header control

    /**
     * Build the header control that changes the language of the open file.
     * @param suffixes - claimed suffixes, longest first.
     * @returns the component.
     */
    function makePicker(suffixes) {
      return function PickLanguageControl({ t, useTabInfo }) {
        const translate = makeTranslate(t)
        const { tab } = useTabInfo()
        const path = filePathOf(tab.contentId)
        const suffix = suffixKeyOf(path, suffixes)
        const choice = useChoice(suffix)
        const automatic = resolveLanguage(undefined, path, suffix)
        const label = resolveLanguage(choice, path, suffix)?.label ?? translate('plain')
        const autoLabel = `${automatic?.label ?? translate('plain')} · ${translate('auto')}`
        return React.createElement(
          'select',
          {
            className: 'dshPickLanguage_select',
            title: `${translate('pickerLabel')}: ${label} · ${translate('memory')}`,
            'aria-label': `${translate('pickerLabel')}: ${label}`,
            'aria-description': translate('memory'),
            'data-pick-language-control': '',
            value: choice === undefined ? 'auto' : byId.has(choice) ? choice : 'text',
            onChange(event) {
              const value = event.target.value
              if (value === 'auto') store.clear(suffix)
              else store.set(suffix, value)
            },
          },
          React.createElement('option', { value: 'auto' }, autoLabel),
          React.createElement('option', { value: 'text' }, translate('plain')),
          LANGUAGES.map(({ id, label }) => React.createElement('option', { key: id, value: id }, label)),
        )
      }
    }

    // ---------------------------------------------------------------- body

    function PlainText({ content, wrap }) {
      return React.createElement('pre', {
        'data-pick-language-preview': '',
        style: { margin: 0, padding: 8, font: 'inherit', whiteSpace: wrap ? 'pre-wrap' : 'pre' },
      }, content.pages.map(page => page.lines === 0 ? null : page.text.split('\n').map((line, index) => {
        const number = page.offset + index
        return React.createElement('span', { key: number, 'data-textpreview-line': number }, line, '\n')
      })))
    }

    function makeBody(suffixes) {
      return function PickLanguageBody({ content, resourceAddress, wrap, scrollportRef, renderFactorySlot }) {
        const path = filePathOf(resourceAddress)
        const suffix = suffixKeyOf(path, suffixes)
        const language = resolveLanguage(useChoice(suffix), path, suffix)
        const [failedAddress, setFailedAddress] = React.useState(null)
        if (content?.kind !== 'text') return null
        const fallback = React.createElement(PlainText, { content, wrap })
        if (failedAddress === resourceAddress || !renderFactorySlot) return fallback
        return renderFactorySlot('code.viewer', {
          code: content.text,
          path: language ? `preview.${language.extensions[0]}` : undefined,
          wrap,
          partial: !content.eof,
          scrollportRef,
          onLoadFailure() {
            scrollportRef(null)
            setFailedAddress(resourceAddress)
          },
        }, { fallback })
      }
    }

    // ---------------------------------------------------------------- apply

    /**
     * Register the stylesheet once for the lifetime of the plugin.
     * @param ctx - plugin context.
     */
    const IDE_KEY = 'dsh-code-reader-plus/ide'
    const IDE_NAMES = new Map([['vscode', 'VS Code'], ['cursor', 'Cursor']])

    const IDE_ICON = { key: 'code-reader-plus.ide' }
    const IDE_ROUTE = 'code-reader-plus/open'

    function IdeIcon() {
      return React.createElement('svg', {
        viewBox: '0 0 24 24', width: '1em', height: '1em', 'aria-hidden': true,
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
      }, React.createElement('path', { d: 'M7 6 2 12l5 6m10-12 5 6-5 6M14 4l-4 16' }))
    }

    async function loadEditors(signal) {
      try {
        const response = await window.fetch(IDE_ROUTE, { method: 'GET', signal, headers: { accept: 'application/json' } })
        if (response.status === 403 || response.status === 404) return []
        if (!response.ok) return null
        const { editors } = await response.json()
        return Array.isArray(editors) ? editors.filter(id => IDE_NAMES.has(id)) : null
      } catch { return null }
    }

    function registerIde(ctx, t) {
      const lifetime = new AbortController()
      ctx.effect(() => () => lifetime.abort())
      let state = { preferred: '', editors: undefined, temporary: false }
      try {
        const saved = window.localStorage.getItem(IDE_KEY)
        if (IDE_NAMES.has(saved)) state.preferred = saved
      } catch {}
      const listeners = new Set()
      function subscribe(listener) {
        listeners.add(listener)
        return () => listeners.delete(listener)
      }
      function update(patch) {
        state = { ...state, ...patch }
        for (const listener of listeners) listener()
      }
      function choose(editor) {
        if (editor && !state.editors?.includes(editor)) return
        let temporary = false
        try {
          if (editor) window.localStorage.setItem(IDE_KEY, editor)
          else window.localStorage.removeItem(IDE_KEY)
        } catch { temporary = true }
        update({ preferred: editor, temporary })
      }

      async function requestEditors() {
        const editors = await loadEditors(AbortSignal.any([lifetime.signal, AbortSignal.timeout(750)]))
        if (!lifetime.signal.aborted) update({ editors })
        return editors
      }
      let ready = requestEditors()
      function retry() {
        update({ editors: undefined })
        ready = requestEditors()
      }
      async function getEditor() {
        const editors = await (ready ??= requestEditors())
        if (!editors?.length) {
          ready = undefined
          return undefined
        }
        return state.preferred ? editors.find(id => id === state.preferred) : editors[0]
      }

      function IdeSettings({ t, view }) {
        const tr = makeTranslate(t)
        const { editors, preferred, temporary } = React.useSyncExternalStore(subscribe, () => state)
        if (view === 'summary') return tr('ideHint')
        const h = React.createElement
        const available = !!editors?.length
        const missing = preferred && available && !editors.includes(preferred)
        const hint = editors === undefined ? tr('ideLoading') : editors === null ? tr('ideError')
          : !available ? tr('ideNone') : missing ? tr('ideMissing').replace('{editor}', IDE_NAMES.get(preferred)) : tr('ideHint')
        return h('div', { className: 'dshCodeReader_ide' },
          h('div', { className: 'dshCodeReader_description' },
            h('strong', null, tr('ideLabel')),
            h('span', { role: 'status' }, hint),
            temporary && h('span', { role: 'alert' }, tr('ideTemporary')),
          ),
          available && h('select', {
            className: 'dshPickLanguage_select', 'aria-label': tr('ideLabel'), 'aria-description': hint,
            value: preferred, onChange: event => choose(event.target.value),
          },
            missing && h('option', { value: preferred, disabled: true }, IDE_NAMES.get(preferred)),
            h('option', { value: '' }, tr('ideAuto').replace('{editor}', IDE_NAMES.get(editors[0]))),
            editors.map(id => h('option', { key: id, value: id }, IDE_NAMES.get(id))),
          ),
          h('button', { type: 'button', onClick: retry, disabled: editors === undefined }, tr('ideRescan')),
        )
      }
      ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register(
        { name: 'plugins.bundle.config', key: 'dsh-pick-language', locale: NS }, IdeSettings,
      ))
      ctx.inject(['contextMenus'], scope => registerIdeMenu(scope, t, lifetime.signal, getEditor))
    }

    function registerIdeMenu(ctx, t, lifetime, getEditor) {
      ctx.slots.inject('contextMenu.icon', () => ctx.slots.register(
        { name: 'contextMenu.icon', key: IDE_ICON.key }, IdeIcon,
      ))
      ctx.effect(() => ctx.contextMenus.register({
        id: 'code-reader-plus.ide', target: 'file', order: 110,
        async resolve({ sessionId, hostId, path, line }, signal) {
          if (hostId !== undefined || !sessionId || typeof path !== 'string'
            || !/^(?:[a-z]:[\\/]|\/(?![\\/]))/iu.test(path)) return []
          const editor = await getEditor()
          if (!editor || signal.aborted) return []
          const hasLine = Number.isSafeInteger(line) && line > 0
          const suffix = hasLine ? t('ideLine').replace('{n}', String(line)) : ''
          const name = IDE_NAMES.get(editor)
          return [{
            id: editor, icon: IDE_ICON, label: t('openEditor').replace('{editor}', name) + suffix,
            async run() {
              let response
              try {
                response = await window.fetch(IDE_ROUTE, {
                  signal: AbortSignal.any([lifetime, AbortSignal.timeout(8000)]),
                  method: 'POST', headers: { 'content-type': 'application/json' },
                  body: JSON.stringify({ sessionId, path, editor, ...(hasLine ? { line } : {}) }),
                })
              } catch {}
              if (response?.status !== 204) {
                const error = await response?.json().catch(() => null)
                const key = error?.code === 'file-unavailable' ? 'fileMissing'
                  : error?.code === 'editor-unavailable' ? 'ideUnavailable'
                  : error?.code === 'outside-workspace' ? 'localOnly'
                    : error?.code === 'launch-failed' ? 'openFailed' : 'retryOpen'
                ctx.contextMenus.notify(t(key).replace('{editor}', name), false)
              }
            },
          }]
        },
      }))
    }

    function registerStyles(ctx) {
      ctx.effect(() => {
        const element = document.createElement('style')
        element.dataset.dshPluginCss = 'dsh-pick-language'
        element.textContent = STYLES
        document.head.appendChild(element)
        return () => {
          element.remove()
        }
      })
    }

    return {
      inject: ['slots', 'locale', 'documentPreviews'],
      apply(ctx) {
        const config = normalizeConfig(readHostConfig())
        const suffixes = claimSuffixes(config, ctx.documentPreviews)
        // `resolveLanguage` reads the configured defaults from module scope.
        DEFAULTS = config
        registerStyles(ctx)
        ctx.effect(() => ctx.locale.register(NS, { zh: DICTS.zh, en: DICTS.en }))
        const t = ctx.locale.bind(NS)
        registerIde(ctx, makeTranslate(t))
        ctx.effect(() => ctx.documentPreviews.register({
          id: PREVIEW_ID,
          extensions: suffixes,
          priority: 'extension',
          title: () => makeTranslate(t)('viewerTitle'),
          loading: 'text-pages',
          wrap: true,
          sourceLines: true,
        }))
        ctx.effect(() => ctx.slots.inject('sidebar.right.tab.document', () => ctx.slots.register(
          { name: 'sidebar.right.tab.document', key: PREVIEW_ID, locale: NS },
          makeBody(suffixes),
        )))
        ctx.effect(() => ctx.slots.inject('sidebar.right.tab.document.action', () => ctx.slots.register(
          { name: 'sidebar.right.tab.document.action', key: PREVIEW_ID, locale: NS },
          makePicker(suffixes),
        )))
      },
    }
  },
})
