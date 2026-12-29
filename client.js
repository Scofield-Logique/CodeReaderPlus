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
        pickerLabel: '选择语法高亮语言',
        memory: '按后缀记忆',
        auto: '自动（按文件后缀）',
        plain: '纯文本',
      },
      en: {
        viewerTitle: 'Code Reader Plus',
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
