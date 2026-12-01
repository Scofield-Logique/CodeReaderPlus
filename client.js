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

    let primitives = {}
    try {
      primitives = require('@deepseek-ai/dsh-client-ui-primitives') ?? {}
    } catch (error) {
      // The seed table always carries this module; a miss leaves the plain
      // <pre> fallback below, which still lets the user pick a language.
      console.warn('[dsh-pick-language] primitives unavailable:', error)
    }
    const CodeBlock = primitives.CodeBlock
    const Menu = primitives.Menu
    const languageForPath = primitives.languageForPath
    const CODE_HIGHLIGHT_EXTENSIONS = Array.isArray(primitives.CODE_HIGHLIGHT_EXTENSIONS)
      ? primitives.CODE_HIGHLIGHT_EXTENSIONS
      : []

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
        viewerTitle: '语法高亮预览',
        pickerLabel: '选择语法高亮语言',
        memory: '按后缀记忆',
        auto: '自动（按文件后缀）',
        plain: '纯文本',
        copy: '复制',
        copied: '已复制',
        codeLabel: '代码',
        wrap: '自动换行',
        nowrap: '不换行',
      },
      en: {
        viewerTitle: 'Syntax highlight preview',
        pickerLabel: 'Highlight language',
        memory: 'remembered per suffix',
        auto: 'Auto (by file suffix)',
        plain: 'Plain text',
        copy: 'Copy',
        copied: 'Copied',
        codeLabel: 'Code',
        wrap: 'Wrap',
        nowrap: 'No wrap',
      },
    }

    /**
     * Highlight languages this picker offers, common ones first. Every id is a
     * grammar name the client highlighter knows; an unknown id degrades to
     * plain text instead of throwing.
     */
    const LANGUAGES = [
      ['lua', 'Lua'],
      ['typescript', 'TypeScript / JavaScript'],
      ['python', 'Python'],
      ['json', 'JSON'],
      ['shellscript', 'Shell / Bash'],
      ['yaml', 'YAML'],
      ['toml', 'TOML'],
      ['markdown', 'Markdown'],
      ['html', 'HTML'],
      ['css', 'CSS'],
      ['sql', 'SQL'],
      ['c', 'C'],
      ['cpp', 'C++'],
      ['csharp', 'C#'],
      ['java', 'Java'],
      ['go', 'Go'],
      ['rust', 'Rust'],
      ['php', 'PHP'],
      ['ruby', 'Ruby'],
      ['kotlin', 'Kotlin'],
      ['swift', 'Swift'],
      ['xml', 'XML'],
      ['ini', 'INI / Properties'],
      ['diff', 'Diff'],
      ['dotenv', 'dotenv'],
      ['csv', 'CSV'],
      ['log', 'Log'],
      ['make', 'Makefile'],
      ['cmake', 'CMake'],
      ['hcl', 'HCL / Terraform'],
      ['nix', 'Nix'],
      ['proto', 'Protocol Buffers'],
      ['graphql', 'GraphQL'],
      ['bat', 'Batch'],
      ['powershell', 'PowerShell'],
      ['fish', 'Fish'],
      ['rst', 'reStructuredText'],
      ['latex', 'LaTeX'],
      ['bibtex', 'BibTeX'],
      ['asciidoc', 'AsciiDoc'],
      ['r', 'R'],
      ['julia', 'Julia'],
      ['dart', 'Dart'],
      ['scala', 'Scala'],
      ['clojure', 'Clojure'],
      ['erlang', 'Erlang'],
      ['elixir', 'Elixir'],
      ['haskell', 'Haskell'],
      ['fsharp', 'F#'],
      ['vb', 'Visual Basic'],
      ['perl', 'Perl'],
      ['verilog', 'Verilog'],
      ['system-verilog', 'SystemVerilog'],
      ['vue', 'Vue'],
      ['svelte', 'Svelte'],
      ['groovy', 'Groovy'],
      ['mdx', 'MDX'],
      ['scss', 'SCSS'],
      ['less', 'Less'],
      ['text', 'Plain text'],
    ].map(([id, label]) => ({ id, label }))

    const LANGUAGE_LABELS = new Map(LANGUAGES.map(language => [language.id, language.label]))

    /**
     * Suffixes that a richer built-in preview owns (markdown, html, excel).
     * Broad mode leaves them alone so switching it on never turns rendered
     * documents into raw code.
     */
    const RICH_PREVIEW_SUFFIXES = new Set(['md', 'markdown', 'mdx', 'html', 'htm', 'csv', 'tsv'])

    /** Styles, scoped to this plugin's classes; only theme tokens are used. */
    const STYLES = `
.dshPickLanguage_renderer{display:flex;flex:1 1 auto;flex-direction:column;width:100%;height:100%;min-width:0;min-height:0;overflow:hidden;white-space:normal}
.dshPickLanguage_renderer .dshPickLanguage_code{--dsl-code-block-border-radius:0px;--dsl-code-block-line-white-space:pre;--dsl-code-block-background:transparent;display:flex;flex:1 1 auto;flex-direction:column;height:100%;min-height:0;position:static;margin:0;min-width:0}
.dshPickLanguage_renderer .dshPickLanguage_code > [data-code-block-content]{position:relative;display:block;flex:1 1 auto;min-width:0;min-height:0;overflow:auto}
.dshPickLanguage_renderer .dshPickLanguage_code > [data-code-block-content]::-webkit-scrollbar-track{margin:2px}
.dshPickLanguage_renderer .dshPickLanguage_code pre{box-sizing:border-box;padding:16px;min-width:100%;overflow:visible;white-space:pre;word-break:normal;overflow-wrap:normal}
.dshPickLanguage_renderer[data-wrap='true'] .dshPickLanguage_code{--dsl-code-block-line-white-space:pre-wrap}
.dshPickLanguage_renderer[data-wrap='true'] .dshPickLanguage_code pre{white-space:pre-wrap;overflow-wrap:anywhere}
.dshPickLanguage_renderer[data-wrap='true'] .dshPickLanguage_code .line{white-space:pre-wrap;overflow-wrap:anywhere}
.dshPickLanguage_plainCode{box-sizing:border-box;flex:1 1 auto;min-width:0;min-height:0;margin:0;padding:16px;overflow:auto;color:var(--dsw-alias-label-primary);font:var(--dsw-font-xs-13);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:pre}
.dshPickLanguage_tool{display:inline-flex;flex:0 1 auto;align-items:center;justify-content:center;gap:2px;height:28px;min-width:0;max-width:160px;padding:0 6px;overflow:hidden;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1;white-space:nowrap;background:transparent;border:none;border-radius:var(--dsw-radius-sm);cursor:pointer}
@media (hover:hover){.dshPickLanguage_tool:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}}
.dshPickLanguage_tool:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.dshPickLanguage_label{display:block;min-width:0;overflow:hidden;text-overflow:ellipsis}
.dshPickLanguage_chevron{flex:none;width:12px;height:12px;opacity:.8}
.dshPickLanguage_select{height:26px;max-width:180px;padding:0 4px;color:var(--dsw-alias-label-secondary);font-size:12px;background:transparent;border:.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-sm)}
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
    function claimSuffixes(config) {
      const suffixes = config.extensions.slice()
      if (config.allCodeFiles) {
        for (const value of CODE_HIGHLIGHT_EXTENSIONS) {
          const suffix = normalizeSuffix(value)
          if (suffix === undefined || RICH_PREVIEW_SUFFIXES.has(suffix)) continue
          if (!suffixes.includes(suffix)) suffixes.push(suffix)
        }
      }
      return suffixes.sort((left, right) => right.length - left.length)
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
    function resolveLanguage(language, path, suffix) {
      if (language !== undefined && language !== '') return language
      const configured = DEFAULTS.languages[suffix]
      if (configured !== undefined) return configured
      if (typeof languageForPath === 'function' && typeof path === 'string') {
        const derived = languageForPath(path)
        if (typeof derived === 'string' && derived !== '') return derived
      }
      return undefined
    }

    /**
     * Localized label for a language id.
     * @param id - grammar id.
     * @returns the label, or the id itself when unknown.
     */
    function languageLabel(id) {
      if (id === undefined || id === '') return ''
      return LANGUAGE_LABELS.get(id) ?? id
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
      return function PickLanguageControl(props) {
        const { t, useTabInfo } = props
        const translate = makeTranslate(t)
        const [open, setOpen] = React.useState(false)
        const { tab } = useTabInfo()
        const path = filePathOf(tab.contentId)
        const suffix = suffixKeyOf(path, suffixes)
        const choice = useChoice(suffix)
        const language = resolveLanguage(choice, path, suffix)
        const label = language === undefined
          ? translate('auto')
          : language === 'text' ? translate('plain') : languageLabel(language)

        /**
         * @param selected - menu item id: a language, `auto`, or `plain`.
         */
        const select = (selected) => {
          if (selected === 'auto') store.clear(suffix)
          else store.set(suffix, selected)
          setOpen(false)
        }

        const items = [
          { id: 'auto', label: translate('auto') },
          { id: 'text', label: translate('plain') },
          ...LANGUAGES.filter(entry => entry.id !== 'text').map(entry => ({ id: entry.id, label: entry.label })),
        ]

        const button = React.createElement(
          'button',
          {
            type: 'button',
            className: 'dshPickLanguage_tool',
            title: `${translate('pickerLabel')}: ${label} · ${translate('memory')}`,
            'aria-label': `${translate('pickerLabel')}: ${label}`,
            'aria-haspopup': 'menu',
            'aria-expanded': open,
            'data-pick-language-control': '',
            onClick: () => setOpen(value => !value),
          },
          React.createElement('span', { className: 'dshPickLanguage_label' }, label),
          React.createElement(
            'svg',
            { className: 'dshPickLanguage_chevron', viewBox: '0 0 16 16', 'aria-hidden': 'true' },
            React.createElement('path', {
              d: 'M4.5 6.5 8 10l3.5-3.5',
              fill: 'none',
              stroke: 'currentColor',
              strokeWidth: '1.4',
              strokeLinecap: 'round',
              strokeLinejoin: 'round',
            }),
          ),
        )

        if (typeof Menu === 'function') {
          return React.createElement(
            React.Fragment,
            null,
            React.createElement(Menu, {
              open,
              anchor: button,
              items,
              selectedId: choice === undefined ? 'auto' : choice,
              onSelect: select,
              onClose: () => setOpen(false),
              align: 'end',
              portal: true,
              dense: true,
            }),
          )
        }

        // A missing Menu export would otherwise leave the control dead; a native
        // select keeps the language choosable.
        return React.createElement(
          'select',
          {
            className: 'dshPickLanguage_select',
            title: translate('pickerLabel'),
            'aria-label': translate('pickerLabel'),
            'data-pick-language-control': '',
            value: items.some(item => item.id === choice) ? choice : 'auto',
            onChange: event => select(event.target.value),
          },
          items.map(item => React.createElement('option', { key: item.id, value: item.id }, item.label)),
        )
      }
    }

    // ---------------------------------------------------------------- body

    /**
     * Build the document body that renders the file with the resolved language.
     * @param suffixes - claimed suffixes, longest first.
     * @returns the component.
     */
    function makeBody(suffixes) {
      return function PickLanguageBody(props) {
        const { content, resourceAddress, wrap, scrollportRef, t } = props
        const translate = makeTranslate(t)
        const path = filePathOf(resourceAddress)
        const suffix = suffixKeyOf(path, suffixes)
        const choice = useChoice(suffix)
        const language = resolveLanguage(choice, path, suffix)
        if (content === undefined || content === null || content.kind !== 'text') return null
        const block = typeof CodeBlock === 'function'
          ? React.createElement(CodeBlock, {
              className: 'dshPickLanguage_code',
              contentRef: scrollportRef,
              code: content.text,
              lang: language,
              streaming: content.eof !== true,
              wrap: wrap === true,
              lineNumbers: true,
              copyLabel: translate('copy'),
              copiedLabel: translate('copied'),
              toolbarLabels: {
                codeLabel: translate('codeLabel'),
                wrapLabel: translate('wrap'),
                unwrapLabel: translate('nowrap'),
              },
            })
          : React.createElement('pre', { className: 'dshPickLanguage_plainCode' }, content.text)
        return React.createElement(
          'div',
          {
            className: 'dshPickLanguage_renderer',
            'data-pick-language-preview': '',
            'data-code-preview': '',
            'data-wrap': wrap === true,
          },
          block,
        )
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
        const suffixes = claimSuffixes(config)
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
