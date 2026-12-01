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

/** Primitives stand-in: the seed module's exact export names used by the client half. */
const fakePrimitives = {
  CodeBlock: () => null,
  Menu: () => null,
  languageForPath: path => (/\.py$/u.test(path) ? 'python' : undefined),
  CODE_HIGHLIGHT_EXTENSIONS: ['py', 'js', 'html', 'md'],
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
    if (spec === '@deepseek-ai/dsh-client-ui-primitives') return fakePrimitives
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
  assert.equal(ctx.collected.previews[0].title(), '语法高亮预览')
  assert.equal(ctx.collected.dicts.sidebarPickLanguage?.en?.viewerTitle, 'Syntax highlight preview')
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
  assert.ok(!extensions.includes('html'), 'rich built-in previews keep their suffix')
  assert.ok(!extensions.includes('md'), 'markdown keeps its own preview')
  assert.equal(extensions[0], 'lua.txt', 'longest suffix first')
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
