import test from 'node:test'
import assert from 'node:assert/strict'

/** Minimal localStorage stand-in; one instance per test. */
function makeStorage() {
  const map = new Map()
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null
    },
    setItem(key, value) {
      map.set(key, String(value))
    },
    removeItem(key) {
      map.delete(key)
    },
  }
}

/** React stand-in: the smoke test checks wiring, never renders. */
const fakeReact = {
  Fragment: Symbol('Fragment'),
  createElement: (type, props, ...children) => ({ type, props, children }),
  useState: initial => [initial, () => {}],
  useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot(),
}

/** Record one Cordis-shaped context so `apply` can be driven without a browser. */
function makeUiContext() {
  const effects = []
  const previews = []
  const bodies = []
  const actions = []
  const dicts = {}
  return {
    effect(callback) {
      effects.push(callback)
    },
    locale: {
      register(namespace, value) {
        dicts[namespace] = value
        return () => {}
      },
      bind(namespace) {
        return key => dicts[namespace]?.zh?.[key] ?? key
      },
    },
    documentPreviews: {
      getSnapshot() {
        return [{ id: '@deepseek-ai/dsh-client-ui-sidebar-documentpreview/code', extensions: ['py', 'js', 'html', 'md', 'fish', 'svg', 'xhtml'] }]
      },
      register(definition) {
        previews.push(definition)
        return () => {}
      },
    },
    slots: {
      inject(_key, callback) {
        callback()
        return () => {}
      },
      register(meta, Component) {
        const target = meta.name.endsWith('.action') ? actions : bodies
        target.push({ meta, Component })
        return () => {}
      },
    },
    runEffects() {
      for (const callback of effects) callback()
    },
    collected: { previews, bodies, actions, dicts },
  }
}

let generation = 0

/**
 * Import a fresh copy of the browser half, boot it, and apply it.
 * @param config - the global the Host half would publish.
 * @returns the applied context plus the registered bundle.
 */
async function bootClient(config) {
  let bundle
  globalThis.window = {
    localStorage: makeStorage(),
    __ModuleLoader__: {
      load(registration) {
        bundle = registration
      },
    },
  }
  globalThis.window.__DSH_PICK_LANGUAGE__ = config
  globalThis.document = {
    documentElement: { lang: 'zh' },
    createElement: () => ({ dataset: {}, textContent: '', remove() {} }),
    head: { appendChild() {} },
  }
  generation += 1
  await import(`../client.js?smoke=${generation}`)
  assert.equal(bundle?.id, 'dsh-pick-language', 'browser half registers under the package name')

  const ctx = makeUiContext()
  const module = bundle.factory(spec => {
    if (spec === 'react') return fakeReact
    throw new Error(`unexpected require ${spec}`)
  })
  assert.deepEqual(module.inject, ['slots', 'locale', 'documentPreviews'])
  module.apply(ctx)
  ctx.runEffects()
  return { ctx, module }
}

test('defaults claim lua.txt with priority extension', async () => {
  const { ctx } = await bootClient(undefined)
  const { previews, bodies, actions } = ctx.collected
  assert.equal(previews.length, 1, 'exactly one preview definition')
  const preview = previews[0]
  assert.equal(preview.id, 'dsh-pick-language/preview')
  assert.deepEqual(preview.extensions, ['lua.txt'])
  assert.equal(preview.priority, 'extension', 'must outrank the built-in text viewer')
  assert.equal(preview.loading, 'text-pages')
  assert.equal(preview.wrap, true)

  assert.equal(bodies.length, 1)
  assert.equal(actions.length, 1)
  for (const entry of [...bodies, ...actions]) {
    assert.equal(entry.meta.key, preview.id, 'body and control share the preview key')
    assert.equal(entry.meta.locale, 'sidebarPickLanguage')
  }
  assert.deepEqual(bodies[0].meta.name, 'sidebar.right.tab.document')
  assert.deepEqual(actions[0].meta.name, 'sidebar.right.tab.document.action')
  assert.equal(typeof bodies[0].Component, 'function')
  assert.equal(typeof actions[0].Component, 'function')
})

test('viewer title follows the locale dictionary', async () => {
  const { ctx } = await bootClient(undefined)
  assert.equal(ctx.collected.previews[0].title(), '代码阅读增强')
  assert.equal(ctx.collected.dicts.sidebarPickLanguage?.en?.viewerTitle, 'Code Reader Plus')
  assert.equal(ctx.collected.dicts.sidebarPickLanguage?.zh?.auto, '自动（按文件后缀）')
})

test('configured suffixes and broad mode widen the claim', async () => {
  const { ctx } = await bootClient({
    extensions: ['txt', '.Lua.TXT'],
    allCodeFiles: true,
    languages: { 'lua.txt': 'python' },
  })
  const extensions = ctx.collected.previews[0].extensions
  assert.ok(extensions.includes('lua.txt'))
  assert.ok(extensions.includes('txt'))
  assert.ok(extensions.includes('py'), 'plain code suffixes join in broad mode')
  assert.ok(extensions.includes('js'))
  assert.ok(extensions.includes('fish'), 'follow the host extension list even for unhighlighted file types')
  assert.ok(!extensions.includes('html'), 'rich built-in previews keep their suffix')
  assert.ok(!extensions.includes('svg'), 'SVG keeps its image preview')
  assert.ok(extensions.includes('xhtml'), 'XHTML has no built-in HTML preview')
  assert.ok(!extensions.includes('md'), 'markdown keeps its own preview')
  assert.equal(extensions[0], 'lua.txt', 'longest suffix first')
})

test('compound suffix choices drive the native code viewer, preserve navigation and reset to Auto', async () => {
  const { ctx } = await bootClient({ extensions: ['txt', 'lua.txt'] })
  const { bodies, actions } = ctx.collected
  const resourceAddress = 'dsh-resource://file/session/s/My%20Script.LUA.TXT?host=remote'
  const content = { kind: 'text', text: 'local x = 1', eof: false }
  const scrollportRef = () => {}
  const view = (address = resourceAddress) => {
    let invocation
    bodies[0].Component({ resourceAddress: address, content, wrap: true, scrollportRef,
      renderFactorySlot(name, props, options) { invocation = { name, props, options } },
    })
    assert.equal(invocation?.name, 'code.viewer')
    assert.ok(invocation.options.fallback)
    return invocation.props
  }
  const select = value => {
    const control = actions[0].Component({ content, useTabInfo: () => ({ tab: { contentId: resourceAddress } }) })
    assert.equal(control.type, 'select')
    control.props.onChange({ target: { value } })
  }
  const initial = view()
  assert.match(initial.path, /\.lua$/u)
  assert.equal(initial.code, content.text)
  assert.equal(initial.scrollportRef, scrollportRef)
  assert.equal(initial.wrap, true)
  assert.equal(initial.partial, true)
  assert.equal(typeof initial.onLoadFailure, 'function')
  select('python')
  assert.match(view('dsh-resource://file/session/b/other.lua.txt').path, /\.py$/u)
  assert.doesNotMatch(view('dsh-resource://file/session/s/plain.txt').path ?? '', /\.py$/u)
  assert.deepEqual(JSON.parse(window.localStorage.getItem('dsh-pick-language/v1')), { 'lua.txt': 'python' })
  select('text')
  assert.equal(view().path, undefined)
  select('auto')
  content.eof = true
  assert.match(view().path, /\.lua$/u)
  assert.equal(view().partial, false)
  assert.deepEqual(JSON.parse(window.localStorage.getItem('dsh-pick-language/v1')), {})
})

test('automatic hints preserve JSX, apply configured defaults and reject unknown language ids', async () => {
  const { ctx } = await bootClient({
    extensions: ['lua.txt', 'jsx', 'tsx', 'pyi', 'js'],
    languages: { 'lua.txt': 'python', js: 'not-a-grammar' },
  })
  const body = ctx.collected.bodies[0].Component
  const hint = filename => body({ resourceAddress: `dsh-resource://file/session/s/${filename}`,
    content: { kind: 'text', text: '', pages: [], eof: true },
    renderFactorySlot: (_name, options) => options.path,
  })
  assert.match(hint('init.lua.txt'), /\.py$/u)
  assert.match(hint('file.PYI'), /\.py$/u)
  assert.match(hint('view.jsx'), /\.jsx$/u)
  assert.match(hint('view.tsx'), /\.tsx$/u)
  assert.equal(hint('file.js'), undefined)
})

test('a missing code viewer falls back to paged plain text with source line anchors', async () => {
  const { ctx } = await bootClient()
  const content = { kind: 'text', text: 'a\nb\nc', eof: true, pages: [
    { offset: 1, lines: 2, text: 'a\nb' }, { offset: 3, lines: 1, text: 'c' },
  ] }
  const fallback = ctx.collected.bodies[0].Component({ content, resourceAddress: 'dsh-resource://file/session/s/test.lua.txt',
    wrap: true, renderFactorySlot: (_name, _props, options) => options.fallback,
  })
  const page = fallback.type(fallback.props)
  assert.equal(page.props.style.whiteSpace, 'pre-wrap')
  const lines = page.children.flat(Infinity)
  assert.deepEqual(lines.map(row => row.props['data-textpreview-line']), [1, 2, 3])
  assert.equal(lines.flatMap(row => row.children).join(''), content.text + '\n')
})

test('host half publishes a normalized global on index-inject', async () => {
  const { apply, normalizeConfig } = await import('../index.js')
  assert.deepEqual(normalizeConfig(undefined), {
    extensions: ['lua.txt'],
    languages: { 'lua.txt': 'lua' },
    allCodeFiles: false,
  })
  assert.deepEqual(normalizeConfig({ extensions: ['.Lua.TXT', 'txt', ''], languages: { 'Lua.TXT': ' Lua ' } }), {
    extensions: ['lua.txt', 'txt'],
    languages: { 'lua.txt': 'lua' },
    allCodeFiles: false,
  })

  const listeners = []
  const ctx = {
    on(event, listener) {
      listeners.push({ event, listener })
      return () => {}
    },
  }
  apply(ctx, { extensions: ['lua.txt'], allCodeFiles: true })
  assert.equal(listeners.length, 1)
  assert.equal(listeners[0].event, 'webserver/index-inject')
  const table = []
  listeners[0].listener(table)
  assert.deepEqual(table, [{
    kind: 'global',
    name: '__DSH_PICK_LANGUAGE__',
    value: { extensions: ['lua.txt'], languages: { 'lua.txt': 'lua' }, allCodeFiles: true },
  }])
})
