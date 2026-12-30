import { spawn } from 'node:child_process'
import { statSync } from 'node:fs'
import { realpath } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'

export function installedEditors() {
  const editors = new Map()
  const { LOCALAPPDATA, ProgramFiles, HOME } = process.env
  const candidates = process.platform === 'win32'
    ? [LOCALAPPDATA && join(LOCALAPPDATA, 'Programs'), ProgramFiles, process.env['ProgramFiles(x86)']]
        .filter(root => root && isAbsolute(root))
        .flatMap(root => [
          ['vscode', join(root, 'Microsoft VS Code', 'Code.exe')],
          ['cursor', join(root, 'cursor', 'Cursor.exe')],
        ])
    : process.platform === 'darwin'
      ? ['/Applications', ...(HOME ? [join(HOME, 'Applications')] : [])].flatMap(root => [
          ['vscode', join(root, 'Visual Studio Code.app/Contents/MacOS/Electron')],
          ['cursor', join(root, 'Cursor.app/Contents/MacOS/Cursor')],
        ])
      : [['vscode', '/usr/bin/code'], ['cursor', '/usr/bin/cursor'], ['vscode', '/usr/local/bin/code'], ['cursor', '/usr/local/bin/cursor']]
  for (const [id, path] of candidates) {
    try {
      if (!editors.has(id) && statSync(path, { throwIfNoEntry: false })?.isFile()) editors.set(id, path)
    } catch {}
  }
  return editors
}

function launch(executable, args) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(?:DSH_|ELECTRON_|NODE_OPTIONS$|NODE_PATH$)/iu.test(key)))
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      cwd: dirname(executable), detached: true, shell: false, stdio: 'ignore', env,
    })
    child.once('error', reject)
    child.once('spawn', () => {
      const timer = setTimeout(resolve, 350)
      child.once('exit', code => {
        clearTimeout(timer)
        if (code === 0) resolve()
        else reject(new Error('Editor exited before opening the file'))
      })
      child.unref()
    })
  })
}

function localFile(path) {
  if (typeof path !== 'string' || !isAbsolute(path) || /[\x00-\x1f]/u.test(path)) return false
  return process.platform === 'win32' ? /^[a-z]:[\\/][^:]+$/iu.test(path) : !path.startsWith('//')
}

function within(root, path) {
  const part = relative(root, path)
  return part !== '' && part !== '..' && !part.startsWith(`..${sep}`) && !isAbsolute(part)
}

async function openReference(ctx, editors, start, req) {
  if (req.method !== 'POST') return 405
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') return 415
  let body
  try {
    const chunks = []
    let size = 0
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      size += chunk.byteLength
      if (size > 16384) {
        req.resume()
        return 413
      }
      chunks.push(chunk)
    }
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch { return 400 }
  const { sessionId, path, editor, line, hostId } = body ?? {}
  const executable = editors.get(editor)
  if (!executable) return editor === 'vscode' || editor === 'cursor' ? 409 : 400
  if (hostId !== undefined || !localFile(path)
    || typeof sessionId !== 'string' || !sessionId || /[\x00-\x1f/\\]/u.test(sessionId) || sessionId === '..' || sessionId === '.'
    || (line !== undefined && (!Number.isSafeInteger(line) || line < 1))) return 400

  let target
  try {
    const signal = AbortSignal.timeout(5000)
    const scope = await ctx.workspaceFiles.scopeOf(sessionId, signal)
    const root = scope?.roots.find(entry => entry.host.kind === 'local' && within(entry.rootDir, path))
    if (!root) return 403
    const file = await ctx.workspaceFiles.stat(scope, { path }, signal)
    target = await realpath(file.absolutePath)
    if (!localFile(target) || !within(await realpath(root.rootDir), target)) return 403
  } catch { return 404 }

  await start(executable, line === undefined ? [target] : ['--goto', `${target}:${line}:1`])
  return 204
}

export function createIdeRoute(ctx, detectEditors = installedEditors, start = launch) {
  return {
    kind: 'exact', auth: 'required', path: '/code-reader-plus/open',
    async handler(req, res, peer) {
      res.setHeader('cache-control', 'no-store')
      if (peer?.principal?.kind !== 'owner' || !ctx.desktopFiles.canOpen()) {
        res.statusCode = 403
        res.end()
        return
      }
      res.setHeader('content-type', 'application/json; charset=utf-8')
      if (req.method === 'GET') {
        res.statusCode = 200
        res.end(JSON.stringify({ editors: [...detectEditors().keys()] }))
        return
      }
      try {
        res.statusCode = await openReference(ctx, detectEditors(), start, req)
      } catch { res.statusCode = 500 }
      if (res.statusCode === 405) res.setHeader('allow', 'GET, POST')
      if (res.statusCode === 204) return res.end()
      const codes = { 403: 'outside-workspace', 404: 'file-unavailable', 409: 'editor-unavailable', 500: 'launch-failed' }
      res.end(JSON.stringify({ code: codes[res.statusCode] ?? 'invalid-request' }))
    },
  }
}
