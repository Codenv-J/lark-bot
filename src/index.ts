import 'dotenv/config'
import { spawn, execSync } from 'child_process'
import { createInterface } from 'readline'
import { homedir } from 'os'
import { randomUUID } from 'crypto'
import { existsSync, writeFileSync, readFileSync, appendFileSync } from 'fs'
import { buildCard, buildAuthCard } from './card'
import { runClaude } from './claude'
import { replyCard, patchCard, replyText } from './lark'
import { getSession, markStarted, updateCwd } from './session'

function getBotOpenId(): string {
  try {
    const result = execSync('lark-cli auth +whoami --as bot', { encoding: 'utf-8' })
    const match = result.match(/"open_id":\s*"([^"]+)"/)
    return match ? match[1] : ''
  } catch {
    return ''
  }
}

const MY_OPEN_ID = process.env.LARK_BOT_OPEN_ID || getBotOpenId()
if (!MY_OPEN_ID) throw new Error('无法获取 Bot open_id，请检查 lark-cli 配置')
const THROTTLE_MS = 1500
let globalCwd = homedir()

const WRITE_KEYWORDS = [
  // 中文 — 明确修改/删除/部署操作
  '创建', '新建', '生成', '写入', '修改', '编辑', '更新', '删除', '移除',
  '安装', '卸载', '部署', '初始化', '提交', '推送', '合并', '克隆',
  '重构', '重写', '改写', '替换', '修复', '修正', '重命名', '移动', '复制',
  // 英文 — 明确修改/删除/部署操作
  'create', 'write', 'edit', 'modify', 'update', 'delete', 'remove', 'install',
  'uninstall', 'deploy', 'init', 'commit', 'push', 'clone',
  'mkdir', 'touch', 'mv', 'cp', 'rm', 'refactor', 'rewrite', 'rename', 'fix',
  'append', 'replace',
]

function needsWritePermission(text: string): boolean {
  const lower = text.toLowerCase()
  return WRITE_KEYWORDS.some(kw => {
    const re = new RegExp(`(?<![\\u4e00-\\u9fa5a-z0-9_])${kw}(?![\\u4e00-\\u9fa5a-z0-9_])`, 'i')
    return re.test(lower)
  })
}

// 待授权任务：actionId → 任务信息
interface PendingTask {
  cardMsgId: string
  threadId: string
  text: string
  allowWrite: boolean
}
const pendingTasks = new Map<string, PendingTask>()
const processedMessages = new Set<string>()

async function executeTask(task: PendingTask): Promise<void> {
  const { cardMsgId, threadId, text } = task

  let session = getSession(threadId, globalCwd)

  await patchCard(cardMsgId, buildCard('running', '', text))

  let latestText = ''
  let dirty = false
  let done = false

  const timer = setInterval(async () => {
    if (dirty && !done) {
      dirty = false
      await patchCard(cardMsgId, buildCard('running', latestText, text))
    }
  }, THROTTLE_MS)

  const result = await runClaude(session, text, (chunk) => {
    latestText = chunk
    dirty = true
  }, task.allowWrite)

  done = true
  clearInterval(timer)

  const status = result.exitCode === 0 ? 'completed' : 'failed'
  const finalContent = result.text || (result.exitCode === 0 ? '（无输出）' : `退出码 ${result.exitCode}`)
  await patchCard(cardMsgId, buildCard(status, finalContent, text))

  markStarted(threadId)
  console.log(`[done] thread=${threadId} exit=${result.exitCode}`)
}

async function handleMessage(
  senderOpenId: string,
  incomingMsgId: string,
  threadId: string,
  text: string,
): Promise<void> {
  if (senderOpenId !== MY_OPEN_ID) return
  if (processedMessages.has(incomingMsgId)) return
  processedMessages.add(incomingMsgId)

  text = text.trim()
  console.log(`[recv] thread=${threadId} text=${text}`)

  // /cd 命令：只更新当前 thread 的 cwd，不影响全局默认值
  if (text.startsWith('/cd ')) {
    const dir = text.slice(4).trim().replace(/^~/, homedir())
    updateCwd(threadId, dir)
    await replyText(incomingMsgId, `✓ 工作目录已切换到: ${dir}`).catch(() => {})
    return
  }

  // 判断是否需要写权限
  const allowWrite = needsWritePermission(text)

  if (!allowWrite) {
    // 读操作：直接执行，无需授权
    console.log(`[exec] read-only, direct execute, thread=${threadId}`)
    let cardMsgId: string
    try {
      cardMsgId = await replyCard(incomingMsgId, buildCard('running', '', text))
    } catch (e: any) {
      console.error('[reply error]', e.message)
      return
    }
    executeTask({ cardMsgId, threadId, text, allowWrite: false }).catch((e: Error) =>
      console.error('[execute error]', e.message),
    )
    return
  }

  // 写操作：发送授权卡片
  const actionId = randomUUID()
  let cardMsgId: string
  try {
    cardMsgId = await replyCard(incomingMsgId, buildAuthCard(text, actionId))
  } catch (e: any) {
    console.error('[reply error]', e.message)
    return
  }

  pendingTasks.set(actionId, { cardMsgId, threadId, text, allowWrite: true })
  console.log(`[auth] waiting for authorization, actionId=${actionId}`)

  // 超时自动取消（5 分钟）
  setTimeout(() => {
    if (pendingTasks.has(actionId)) {
      pendingTasks.delete(actionId)
      patchCard(cardMsgId, buildCard('failed', '⏰ 授权超时，任务已取消。', text)).catch(() => {})
      console.log(`[auth] timeout, actionId=${actionId}`)
    }
  }, 5 * 60 * 1000)
}

async function handleCardAction(event: any): Promise<void> {
  const openId: string = event?.operator?.open_id ?? ''
  if (openId !== MY_OPEN_ID) return

  // Card JSON 2.0 callback: action.value 来自 behaviors[].value
  const value = event?.action?.value
  if (!value?.id) return

  const actionId: string = value.id
  const action: string = value.action

  const task = pendingTasks.get(actionId)
  if (!task) return
  pendingTasks.delete(actionId)

  if (action === 'cancel') {
    await patchCard(task.cardMsgId, buildCard('failed', '已取消。', task.text)).catch(() => {})
    console.log(`[auth] cancelled, actionId=${actionId}`)
    return
  }

  if (action === 'authorize') {
    console.log(`[auth] authorized, actionId=${actionId}`)
    executeTask(task).catch((e: Error) => console.error('[execute error]', e.message))
  }
}

function ensureRequiredFiles(): void {
  if (!existsSync('.env')) {
    const openId = getBotOpenId()
    const content = openId ? `LARK_BOT_OPEN_ID=${openId}\n` : ''
    writeFileSync('.env', content)
    console.log('[init] 已创建 .env 文件' + (openId ? ` (open_id: ${openId})` : ''))
  }
  if (!existsSync('sessions.json')) {
    writeFileSync('sessions.json', '{}')
    console.log('[init] 已创建 sessions.json 文件')
  }
}

function startEventLoop(): void {
  console.log(`[lark-bot] 启动中，工作目录: ${globalCwd}`)

  const proc = spawn('lark-cli', [
    'event', '+subscribe',
    '--event-types', 'im.message.receive_v1,card.action.trigger',
    '--as', 'bot',
    '--force',
  ])

  proc.stderr.on('data', (d: Buffer) => process.stderr.write(d))

  const rl = createInterface({ input: proc.stdout })
  rl.on('line', (line: string) => {
    line = line.trim()
    if (!line) return
    let event: any
    try { event = JSON.parse(line) } catch { return }

    const eventType: string = event?.header?.event_type ?? ''

    if (eventType === 'im.message.receive_v1') {
      const msg = event?.event?.message
      if (!msg) return

      const senderOpenId: string = event?.event?.sender?.sender_id?.open_id ?? ''
      const messageId: string = msg.message_id ?? ''
      const threadId: string = msg.root_id || messageId

      let text = ''
      try { text = JSON.parse(msg.content).text ?? '' } catch { return }
      if (!text || !messageId) return

      handleMessage(senderOpenId, messageId, threadId, text).catch((e: Error) =>
        console.error('[handle error]', e.message),
      )
      return
    }

    if (eventType === 'card.action.trigger') {
      const ev = event?.event ?? event
      handleCardAction(ev).catch((e: Error) => console.error('[card action error]', e.message))
    }
  })

  proc.on('close', (code: number) => {
    console.error(`[lark-bot] 事件流断开 (exit=${code})，5 秒后重连...`)
    setTimeout(startEventLoop, 5000)
  })
}

ensureRequiredFiles()
startEventLoop()
