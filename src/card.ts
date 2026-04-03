const MAX_LEN = 20000

function convertMarkdown(md: string): string {
  return md
    .replace(/^### (.+)$/gm, '**$1**')
    .replace(/^## (.+)$/gm, '**$1**')
    .replace(/^# (.+)$/gm, '**$1**')
}

export function buildAuthCard(query: string, actionId: string): object {
  return {
    schema: '2.0',
    config: { wide_screen_mode: true, update_multi: true },
    header: {
      title: { tag: 'plain_text', content: '⏳ Claude Code · 等待授权' },
      template: 'orange',
    },
    body: {
      elements: [
        {
          tag: 'markdown',
          content: `<font color='grey'>**问：** ${query}</font>`,
        },
        { tag: 'hr' },
        {
          tag: 'markdown',
          content: '_Claude 需要写入权限执行此操作，请确认后授权。_',
        },
        {
          tag: 'button',
          text: { tag: 'plain_text', content: '✅ 授权执行' },
          type: 'primary',
          behaviors: [
            { type: 'callback', value: { action: 'authorize', id: actionId } },
          ],
        },
        {
          tag: 'button',
          text: { tag: 'plain_text', content: '❌ 取消' },
          type: 'danger',
          behaviors: [
            { type: 'callback', value: { action: 'cancel', id: actionId } },
          ],
        },
      ],
    },
  }
}

export function buildCard(
  status: 'running' | 'completed' | 'failed',
  content: string,
  query: string,
): object {
  const statusConfig = {
    running:   { color: 'blue',  icon: '🔄', label: '思考中' },
    completed: { color: 'green', icon: '✅', label: '完成' },
    failed:    { color: 'red',   icon: '⚠️', label: '失败' },
  }
  const { color, icon, label } = statusConfig[status]

  const elements: object[] = []

  elements.push({
    tag: 'markdown',
    content: `<font color='grey'>**问：** ${query}</font>`,
  })
  elements.push({ tag: 'hr' })

  if (content) {
    const truncated =
      content.length > MAX_LEN
        ? content.slice(0, MAX_LEN) + '\n\n...*（内容过长，已截断）*'
        : content
    elements.push({ tag: 'markdown', content: convertMarkdown(truncated) })
  } else if (status === 'running') {
    elements.push({ tag: 'markdown', content: '_正在处理中，请稍候..._' })
  }

  return {
    schema: '2.0',
    config: { wide_screen_mode: true, update_multi: true },
    header: {
      title: { tag: 'plain_text', content: `${icon} Claude Code · ${label}` },
      template: color,
    },
    body: { elements },
  }
}
