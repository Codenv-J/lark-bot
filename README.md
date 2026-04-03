# lark-bot

将 Claude Code 接入飞书（Lark）的机器人，让你可以在飞书对话中直接向 Claude 发送指令，实时查看执行进度。

## 功能特性

- **智能权限判断**：自动识别读操作（直接执行）与写操作（需授权确认），无需每次手动审批
- **实时进度更新**：执行过程中每 1.5 秒刷新卡片，显示当前工具调用和输出
- **会话持久化**：按飞书 thread 维度管理 Claude 会话，同一话题自动复用上下文
- **工作目录切换**：支持 `/cd <path>` 命令随时切换 Claude 的执行目录
- **断线自动重连**：事件流断开后 5 秒自动重连，无需手动重启

## 依赖前提

| 依赖 | 说明 |
|------|------|
| [Claude Code CLI](https://github.com/anthropics/claude-code) | `claude` 命令需在 PATH 中可用 |
| [lark-cli](https://github.com/larksuite/lark-cli) | `lark-cli` 命令需在 PATH 中可用，且已完成认证配置 |
| Node.js 20+ | TypeScript 运行环境 |

## 快速开始

**1. 克隆项目**

```bash
git clone <repository-url>
cd lark-bot
```

**2. 配置环境变量**

首次启动时会自动创建 `.env` 文件并获取 Bot open_id（需要 `lark-cli` 已登录）。

如需手动配置，编辑 `.env` 文件：

```env
LARK_BOT_OPEN_ID=ou_xxxxxxxxxxxxxxxx
```

> `LARK_BOT_OPEN_ID` 是 Bot 自身的 open_id，用于过滤非本人消息。
> 自动获取失败时，可在飞书开放平台查看应用的 Bot open_id 手动填入。

**2. 安装依赖并启动**

```bash
npm install

# 开发模式（直接运行 TypeScript）
npm start

# 生产模式（先编译再运行）
npm run build
npm run serve
```

启动后 Bot 会自动创建 `.env` 和 `sessions.json`（如不存在），并通过 `lark-cli event +subscribe` 监听飞书事件流。

## 使用方式

在飞书中找到你的 Bot，发送任意消息即可：

- **读操作**（查询、分析、解释等）：Bot 直接开始执行，卡片实时更新进度
- **写操作**（创建、修改、删除、运行等）：Bot 先回复授权卡片，点击 **授权执行** 后任务开始

任务完成后卡片变为绿色并显示结果；失败则显示红色。

### 特殊命令

| 命令 | 说明 |
|------|------|
| `/cd <路径>` | 切换当前 thread 的工作目录，支持 `~` 展开，不影响其他 thread |

## 卡片状态

| 状态 | 颜色 | 含义 |
|------|------|------|
| 等待授权 | 橙色 | 写操作等待用户点击确认（5 分钟超时） |
| 思考中 | 蓝色 | Claude 正在处理 |
| 完成 | 绿色 | 任务执行成功 |
| 失败/取消 | 红色 | 执行出错、用户取消或授权超时 |

> 单次响应超过 20,000 字符时自动截断。

## 会话机制

- 每个飞书 thread（话题/回复串）对应一个独立的 Claude 会话
- 会话状态持久化存储在 `~/lark-bot/sessions.json`

### 每条消息都会 spawn 一个新的 claude CLI 进程

- **新对话**（直接发消息）：用 `--session-id <uuid>` 创建新会话上下文
- **回复消息**：用 `--resume <uuid>` 恢复已有会话，历史对话会被加载进来

**关键**：`threadId` 的计算方式为 `msg.root_id || msg.message_id`。回复消息有 `root_id`（指向话题根消息），与同一话题的所有回复共享同一个 `threadId` 和 session，从而通过 `--resume` 延续对话历史。直接发新消息没有 `root_id`，每次都是新 session。

### 进程与代码版本

Bot 以 `ts-node` 直接解释 TypeScript 源文件运行，**修改代码后需重启进程才能生效**。

## 项目结构

```
lark-bot/
├── src/
│   ├── index.ts      # 主入口：事件循环、消息分发、权限判断、任务调度
│   ├── claude.ts     # Claude CLI 调用封装（流式 JSON 解析）
│   ├── lark.ts       # 飞书 API 封装（发卡片、更新卡片、发文本）
│   ├── card.ts       # 飞书卡片 JSON 构造（授权卡、状态卡）
│   └── session.ts    # 会话状态管理（持久化到 sessions.json）
├── .env              # 环境变量（需手动创建）
├── package.json
└── tsconfig.json
```

## 注意事项

- Bot 仅响应与 `LARK_BOT_OPEN_ID` 匹配的发送者，其他用户的消息会被忽略
- 写操作以 `--dangerously-skip-permissions` 模式运行，授权前请确认指令安全
- Claude 可用工具限定为：`Task, Bash, Read, Write, Edit, Glob, Grep`
