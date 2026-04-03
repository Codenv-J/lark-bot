import { spawn } from 'child_process'

function lark(...args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    const p = spawn('lark-cli', args)
    p.stdout.on('data', (d: Buffer) => chunks.push(d))
    p.stderr.on('data', (d: Buffer) => process.stderr.write(d))
    p.on('close', (code) => {
      const out = Buffer.concat(chunks).toString()
      if (code !== 0 && !out.includes('"ok":true')) {
        reject(new Error(`lark-cli exit ${code}: ${out.slice(0, 300)}`))
      } else {
        resolve(out)
      }
    })
  })
}

export async function replyCard(messageId: string, card: object): Promise<string> {
  const out = await lark(
    'im', '+messages-reply',
    '--message-id', messageId,
    '--as', 'bot',
    '--msg-type', 'interactive',
    '--content', JSON.stringify(card),
  )
  const data = JSON.parse(out)
  return data?.data?.message_id as string
}

export async function patchCard(messageId: string, card: object): Promise<void> {
  try {
    await lark(
      'api', 'PATCH',
      `/open-apis/im/v1/messages/${messageId}`,
      '--as', 'bot',
      '--data', JSON.stringify({ content: JSON.stringify(card) }),
    )
  } catch (e: any) {
    console.error('[patch error]', e.message)
  }
}

export async function replyText(messageId: string, text: string): Promise<void> {
  await lark('im', '+messages-reply', '--message-id', messageId, '--text', text, '--as', 'bot')
}
