/**
 * Client-side mirror of the Harness session artifact layout.
 *
 * The Host owns the real root (`$DSH_HOME/sessions`); the Client only renders
 * the path the desktop app lays down under the default harness home, so the
 * pane bar can show which project directory and which session artifact the
 * leftmost conversation belongs to.
 */

/** Display root of the default harness session store. */
export const SESSIONS_ROOT_DISPLAY = '~/.dsh/sessions'

/** Encode one string as a single filesystem-safe path segment (Host rule, verbatim). */
export function encodeSessionSegment(raw: string): string {
  if (raw.length === 0) throw new Error('cannot encode an empty path segment')
  if (raw === '.') return '~002E'
  if (raw === '..') return '~002E~002E'
  let out = ''
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i)
    const ch = String.fromCharCode(code)
    if (ch !== '~' && /^[A-Za-z0-9._-]$/.test(ch)) out += ch
    else out += `~${code.toString(16).toUpperCase().padStart(4, '0')}`
  }
  return out
}

/** Human-navigable project directory key for a session's working directory (Host rule, verbatim). */
export function projectDirectoryKey(cwd: string): string {
  if (cwd.length === 0) throw new Error('cannot encode an empty project path')
  let readable = ''
  let separatorRun = false
  for (let i = 0; i < cwd.length; i++) {
    const code = cwd.charCodeAt(i)
    const ch = String.fromCharCode(code)
    if (ch === '/' || ch === '\\' || ch === ':') {
      if (!separatorRun) readable += '-'
      separatorRun = true
    } else if (ch !== '~' && /^[A-Za-z0-9._-]$/.test(ch)) {
      readable += ch
      separatorRun = false
    } else {
      readable += `~${code.toString(16).toUpperCase().padStart(4, '0')}`
      separatorRun = false
    }
  }
  const slug = readable.replace(/^-+/, '') || 'root'
  return `--${slug.slice(0, 251)}--`
}

/**
 * Session artifact path under the default harness home.
 * @param cwd - the session's project directory, when the Host projected one.
 * @param sessionId - the session identity.
 * @returns the display path of the session's artifact directory.
 */
export function sessionStorePath(cwd: string | undefined, sessionId: string): string {
  const project = cwd === undefined || cwd === '' ? '_no-cwd' : projectDirectoryKey(cwd)
  return `${SESSIONS_ROOT_DISPLAY}/${project}/${encodeSessionSegment(sessionId)}`
}
