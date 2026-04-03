import { randomUUID } from 'crypto'
import { readFileSync, writeFileSync, existsSync } from 'fs'
import { homedir } from 'os'
import { join } from 'path'

const SESSIONS_FILE = join(homedir(), 'lark-bot', 'sessions.json')

let storeCache: SessionStore | null = null

export interface ThreadSession {
  sessionId: string
  started: boolean
  cwd: string
  createdAt: number
  lastActiveAt: number
}

type SessionStore = Record<string, ThreadSession>

function load(): SessionStore {
  if (storeCache) return storeCache
  if (!existsSync(SESSIONS_FILE)) return (storeCache = {})
  try {
    storeCache = JSON.parse(readFileSync(SESSIONS_FILE, 'utf-8'))
    return storeCache!
  } catch {
    return (storeCache = {})
  }
}

function save(store: SessionStore): void {
  storeCache = store
  writeFileSync(SESSIONS_FILE, JSON.stringify(store, null, 2), 'utf-8')
}

export function getSession(threadId: string, defaultCwd: string): ThreadSession {
  const store = load()
  if (store[threadId]) return store[threadId]
  const session: ThreadSession = {
    sessionId: randomUUID(),
    started: false,
    cwd: defaultCwd,
    createdAt: Date.now(),
    lastActiveAt: Date.now(),
  }
  store[threadId] = session
  save(store)
  return session
}

export function markStarted(threadId: string): void {
  const store = load()
  if (store[threadId]) {
    store[threadId].started = true
    store[threadId].lastActiveAt = Date.now()
    save(store)
  }
}

export function updateCwd(threadId: string, cwd: string): void {
  const store = load()
  if (store[threadId]) {
    store[threadId].cwd = cwd
    save(store)
  }
}
