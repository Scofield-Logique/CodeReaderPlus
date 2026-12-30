/**
 * dsh-pick-language — Host half.
 *
 * The browser half needs the user's configuration (which suffixes to claim and
 * which language each one starts with). DSH's web server hands plugin-owned
 * boot values to the page through `webserver/index-inject`: every subscriber
 * pushes JSON-serializable rows into a fresh table that the index renderer
 * turns into a `globalThis[...] = ...` script ahead of the page entry. This half
 * therefore only normalizes its config and publishes it; every rendering
 * decision belongs to the browser half.
 *
 * @module dsh-pick-language
 */

/** Suffixes whose preview this plugin claims unless the config says otherwise. */
import { createIdeRoute } from './ide.js'

const DEFAULT_EXTENSIONS = ['lua.txt']

/** Default highlight language per suffix, keyed by the normalized suffix. */
const DEFAULT_LANGUAGES = { 'lua.txt': 'lua' }

/** The global name the browser half reads (`globalThis.__DSH_PICK_LANGUAGE__`). */
const CONFIG_GLOBAL = '__DSH_PICK_LANGUAGE__'

/**
 * Normalize one suffix the same way the preview registry does: lowercase, no
 * leading dot. An empty result is dropped rather than claimed.
 * @param value - raw suffix from config.
 * @returns the normalized suffix, or undefined when nothing is left.
 */
function normalizeSuffix(value) {
  if (typeof value !== 'string') return undefined
  const suffix = value.trim().toLowerCase().replace(/^\.+/u, '')
  return suffix === '' ? undefined : suffix
}

/**
 * Project an arbitrary config value onto the shape the browser half expects.
 * Unknown fields are ignored, so a config written for a newer version still
 * loads, and a missing or malformed field falls back instead of failing the
 * plugin.
 * @param input - the Loader entry config (may be undefined).
 * @returns a JSON-serializable configuration.
 */
export function normalizeConfig(input) {
  const raw = input !== null && typeof input === 'object' ? input : {}
  const extensions = Array.isArray(raw.extensions)
    ? raw.extensions.map(normalizeSuffix).filter(suffix => suffix !== undefined)
    : DEFAULT_EXTENSIONS
  const languages = {}
  if (raw.languages !== null && typeof raw.languages === 'object' && !Array.isArray(raw.languages)) {
    for (const [key, value] of Object.entries(raw.languages)) {
      const suffix = normalizeSuffix(key)
      const language = typeof value === 'string' ? value.trim().toLowerCase() : ''
      if (suffix !== undefined && language !== '') languages[suffix] = language
    }
  } else {
    Object.assign(languages, DEFAULT_LANGUAGES)
  }
  return {
    extensions: extensions.length === 0 ? DEFAULT_EXTENSIONS.slice() : extensions,
    languages: Object.keys(languages).length === 0 ? { ...DEFAULT_LANGUAGES } : languages,
    allCodeFiles: raw.allCodeFiles === true,
  }
}

/**
 * Publish the normalized configuration to every page this Host serves.
 * @param ctx - owning plugin context.
 * @param config - the Loader entry config.
 */
export function apply(ctx, config) {
  const value = normalizeConfig(config)
  ctx.on('webserver/index-inject', (table) => {
    table.push({ kind: 'global', name: CONFIG_GLOBAL, value })
  })
  ctx.inject(['webServer', 'workspaceFiles', 'desktopFiles'], scope => {
    if (!scope.desktopFiles.canOpen()) return
    scope.effect(() => scope.webServer.register(createIdeRoute(scope)))
  })
}
