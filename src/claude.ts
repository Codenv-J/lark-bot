import { spawn } from 'child_process'
import { ThreadSession } from './session'

export interface ClaudeResult {
  text: string
  exitCode: number
}

/**
 * 调用 claude CLI，流式返回进度提示。
 * onProgress: 每次有新事件时回调（用于实时更新卡片状态）
 * 返回最终 result 文本。
 */
export async function runClaude(
  session: ThreadSession,
  prompt: string,
  onProgress: (status: string) => void,
  allowWrite = false,
): Promise<ClaudeResult> {
  const args = buildArgs(session, prompt, allowWrite)

  return new Promise((resolve) => {
    const proc = spawn('claude', args, {
      cwd: session.cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' },
    })

    let finalText = ''
    let toolCount = 0
    let turnCount = 0

    proc.stdout.on('data', (chunk: Buffer) => {
      const lines = chunk.toString().split('\n')
      for (const line of lines) {
        if (!line.trim()) continue
        try {
          const event = JSON.parse(line)

          // 工具调用：显示正在使用的工具名
          if (event.type === 'assistant' && event.message?.content) {
            for (const block of event.message.content) {
              if (block.type === 'tool_use') {
                toolCount++
                onProgress(`🔧 调用工具 ${block.name}（第 ${toolCount} 次）...`)
              }
              if (block.type === 'text' && block.text?.trim()) {
                turnCount++
                onProgress(`💭 思考中...（第 ${turnCount} 轮）`)
              }
            }
          }

          // 最终结果
          if (event.type === 'result') {
            finalText = event.result ?? ''
          }
        } catch {
          // 忽略非 JSON 行
        }
      }
    })

    proc.stderr.on('data', (chunk: Buffer) => {
      process.stderr.write(`[claude stderr] ${chunk.toString()}`)
    })

    proc.on('close', (code) => {
      resolve({ text: finalText.trim(), exitCode: code ?? 0 })
    })
  })
}

function buildArgs(session: ThreadSession, prompt: string, allowWrite: boolean): string[] {
  const base = ['-p', prompt, '--output-format', 'stream-json', '--verbose']
  base.push('--allowedTools', 'Task,Bash,Read,Write,Edit,Glob,Grep')
  if (allowWrite) base.push('--dangerously-skip-permissions')

  if (!session.started) {
    return [...base, '--session-id', session.sessionId]
  } else {
    return [...base, '--resume', session.sessionId]
  }
}
