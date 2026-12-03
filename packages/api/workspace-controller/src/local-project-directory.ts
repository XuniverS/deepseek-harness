/** Desktop project directories anchored to the Host account's home. */

import type { Stats } from 'node:fs'
import { lstat, mkdir, realpath, rmdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { RemoteError, remoteErrorOf } from '@deepseek-ai/dsh-typert-protocol'
import { DEFAULT_WORKSPACE_DIRECTORY } from './default-workspace.ts'

/**
 * Validate one project directory name before any filesystem mutation.
 * @param input - user-entered directory name.
 * @returns the trimmed name.
 */
export function normalizeProjectName(input: string): string {
  const name = input.trim()
  // Treat Windows device paths and alternate-stream syntax as invalid across platforms.
  if (name === '' || name.endsWith('.') || /[/\\:*?"<>|]/u.test(name)
    || [...name].some(char => char.charCodeAt(0) < 32)
    || /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\s*\.|$)/iu.test(name)) {
    throw new RemoteError('gateway/bad-request', 'A project name must be one valid directory name', {})
  }
  return name
}

interface DirectoryIdentity {
  readonly path: string
  readonly stat: Stats
}

async function identifyDirectory(path: string): Promise<DirectoryIdentity> {
  const stat = await lstat(path)
  if (!stat.isDirectory()) throw new Error(`'${path}' must be a directory without a symbolic link`)
  return { path, stat }
}

async function verifyDirectory(directory: DirectoryIdentity): Promise<void> {
  const { stat } = await identifyDirectory(directory.path)
  if (stat.dev !== directory.stat.dev || stat.ino !== directory.stat.ino) {
    throw new Error(`'${directory.path}' changed while preparing the Workspace`)
  }
}

async function localProjectRoot(): Promise<DirectoryIdentity> {
  const path = join(await realpath(homedir()), 'dsh')
  await mkdir(path).catch((error: unknown) => {
    if (!isExistingPath(error)) throw error
  })
  return await identifyDirectory(path)
}

function isExistingPath(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'EEXIST'
}

async function verifyChild(root: DirectoryIdentity, child: DirectoryIdentity): Promise<void> {
  const canonical = await realpath(child.path)
  if (dirname(canonical) !== root.path) throw new Error(`'${child.path}' resolved outside the projects directory`)
  await verifyDirectory(root)
  await verifyDirectory(child)
}

/**
 * Create one new child using exclusive mkdir. Remove only the empty directory this call owns if registration definitely fails.
 * @param name - validated project name.
 * @param register - persist the prepared child in the Workspace registry.
 * @returns the result of registration.
 */
export async function createLocalProjectDirectory<T>(name: string, register: (path: string) => Promise<T>): Promise<T> {
  let path = join(homedir(), 'dsh', name)
  try {
    const root = await localProjectRoot()
    path = join(root.path, name)
    await mkdir(path).catch((error: unknown) => {
      if (!isExistingPath(error)) throw error
      throw new RemoteError('workspace/name-conflict', `Project directory '${name}' already exists`, { name })
    })
    const child = await identifyDirectory(path)
    try {
      await verifyChild(root, child)
      return await register(path)
    } catch (error) {
      // The registry keeps its recovery marker when its transaction and rollback both fail.
      if (error instanceof AggregateError) throw error
      try {
        await verifyChild(root, child)
        await rmdir(path)
      } catch (cleanupError) {
        throw new AggregateError([error, cleanupError], `Project directory '${name}' was retained after creation failed`)
      }
      throw error
    }
  } catch (error) {
    if (remoteErrorOf(error) !== undefined) throw error
    throw new RemoteError('workspace/invalid-path',
      `Cannot create a Workspace at '${path}': ${error instanceof Error ? error.message : String(error)}`,
      { path },
      { cause: error },
    )
  }
}

/**
 * Prepare or reuse the fixed Desktop first-use directory under ~/dsh.
 * @param signal - caller lifetime.
 * @returns the absolute contained directory path.
 */
export async function localDefaultWorkspaceDirectory(signal: AbortSignal): Promise<string> {
  signal.throwIfAborted()
  const root = await localProjectRoot()
  signal.throwIfAborted()
  const path = join(root.path, DEFAULT_WORKSPACE_DIRECTORY)
  await mkdir(path).catch((error: unknown) => {
    if (!isExistingPath(error)) throw error
  })
  await verifyChild(root, await identifyDirectory(path))
  return path
}
