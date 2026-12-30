import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { after, test } from 'node:test'
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createIdeRoute } from '../ide.js'

const workspace = await realpath(await mkdtemp(join(tmpdir(), 'code-reader-plus-')))
after(() => rm(workspace, { recursive: true, force: true }))
const request = { sessionId: 'local', path: resolve(workspace, '代码 空格 & #.ts'), line: 42, editor: 'cursor' }
await writeFile(request.path, 'const example = 1')
const owner = { principal: { kind: 'owner' } }

function fixture() {
  const launches = []
  const ctx = {
    desktopFiles: { canOpen: () => true },
    workspaceFiles: {
      scopeOf: async id => ({ sessionId: id, roots: [{ host: { kind: id }, rootDir: workspace }] }),
      async stat(scope, { path }) {
        assert.equal(scope.sessionId, 'local')
        if (path.endsWith('gone.js')) throw new Error('missing')
        return { absolutePath: path }
      },
    },
  }
  const route = createIdeRoute(ctx, () => new Map([['cursor', 'editor.exe']]), async (exe, args) => {
    launches.push([exe, args])
  })
  async function send(data, { peer = owner, method = 'POST', type = 'application/json' } = {}) {
    const req = Readable.from([Buffer.from(typeof data === 'string' ? data : JSON.stringify(data))])
    req.method = method
    req.headers = { 'content-type': type }
    const res = { end() {}, setHeader() {} }
    await route.handler(req, res, peer)
    return res.statusCode
  }
  return { send, launches, ctx, route }
}

test('host passes one literal filename with a line to the installed IDE, or the bare file without a line', async () => {
  const { send, launches, route } = fixture()
  assert.equal(route.auth, 'required')
  assert.equal(route.path, '/code-reader-plus/open')
  assert.equal(await send(request), 204)
  assert.equal(await send({ ...request, line: undefined }), 204)
  assert.deepEqual(launches, [
    ['editor.exe', ['--goto', `${request.path}:42:1`]],
    ['editor.exe', [request.path]],
  ])
})

test('retrying editor detection discovers a newly installed IDE without restarting the plugin', async () => {
  const { ctx } = fixture()
  const installed = new Map()
  const route = createIdeRoute(ctx, () => new Map(installed))
  async function catalog() {
    let body
    const res = { setHeader() {}, end(data) { body = data } }
    await route.handler({ method: 'GET' }, res, owner)
    assert.equal(res.statusCode, 200)
    return JSON.parse(body).editors
  }
  assert.deepEqual(await catalog(), [])
  installed.set('cursor', 'editor.exe')
  assert.deepEqual(await catalog(), ['cursor'])
  installed.clear()
  assert.deepEqual(await catalog(), [])
})

test('HTTP catalog and file action share one owner-only route without exposing executable paths', async t => {
  const { route, launches } = fixture()
  const server = createServer((req, res) => route.handler(req, res, owner))
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  const url = `http://127.0.0.1:${server.address().port}${route.path}`
  const signal = AbortSignal.timeout(3000)
  const catalog = await fetch(url, { signal })
  assert.deepEqual(await catalog.json(), { editors: ['cursor'] })
  assert.equal(launches.length, 0)
  const post = data => fetch(url, { method: 'POST', signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) })
  const missing = await post({ ...request, path: join(workspace, 'gone.js') })
  assert.equal(missing.status, 404)
  assert.equal((await missing.json()).code, 'file-unavailable')
  const unavailable = await post({ ...request, editor: 'vscode' })
  assert.equal(unavailable.status, 409)
  assert.equal((await unavailable.json()).code, 'editor-unavailable')
  assert.equal((await post(request)).status, 204)
  assert.deepEqual(launches, [['editor.exe', ['--goto', `${request.path}:42:1`]]])
})

test('host refuses untrusted, remote, missing or invalid file targets before launch', async () => {
  const { send, launches, ctx } = fixture()
  assert.equal(await send(request, { peer: { principal: { kind: 'guest' } } }), 403)
  assert.equal(await send(request, { method: 'GET', peer: null }), 403)
  assert.equal(await send(request, { method: 'DELETE' }), 405)
  assert.equal(await send(request, { type: 'text/plain' }), 415)
  assert.equal(await send('{'), 400)
  assert.equal(await send('x'.repeat(65536)), 413)
  for (const change of [{ line: 0 }, { line: '7' }, { line: 2.1 }, { editor: 'sh' }, { path: 'untitled.js' },
    { hostId: 'remote' }, { path: '//remote/share/demo.ts' }, { sessionId: '' }]) {
    assert.equal(await send({ ...request, ...change }), 400)
  }
  assert.equal(await send({ ...request, sessionId: 'exec-host' }), 403)
  assert.equal(await send({ ...request, path: join(workspace, '..', 'outside.js') }), 403)
  assert.equal(await send({ ...request, path: join(workspace, 'gone.js') }), 404)
  ctx.desktopFiles.canOpen = () => false
  assert.equal(await send(request), 403)
  assert.deepEqual(launches, [])
})
