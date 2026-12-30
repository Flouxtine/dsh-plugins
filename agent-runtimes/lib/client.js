/**
 * Client half of the Agent Runtimes bundle.
 *
 * One console for every supported agent runtime on this machine. It polls the
 * Host snapshot, lists each runtime with its live session state, and raises a
 * reminder — an in-panel banner, a sidebar badge, an overlay toast and an
 * optional desktop notification — whenever a runtime reports a pending approval.
 */
window.__ModuleLoader__.load({
  id: '@local/agent-runtimes',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useEffect, useMemo, useRef, useState } = React;

    const NS = 'agent-runtimes';
    const PANEL_ID = 'agent-runtimes';
    const API = '/api/agent-runtimes';
    const POLL_MS = 2500;
    const REMINDER_MS = 14000;
    const NOTIFY_KEY = 'dsh.local.agent-runtimes.notify';
    const HIVE_KEY = 'dsh.local.agent-runtimes.hive';
    const HIVE_METRIC_KEY = 'dsh.local.agent-runtimes.hive-metric';
    // Four faces share one key now; older builds only knew the comb/list
    // pair, so their HIVE_KEY choice seeds the default.
    const VIEW_KEY = 'dsh.local.agent-runtimes.view';
    const CLOCK_MS = 15000;

    /** Bound once in apply(); components read it on every render. */
    let t = (key) => key;

    const dictionaries = {
      en: {
        panel: 'Agent runtimes',
        description: 'One console for the agent runtimes on this machine, with approval reminders.',
        'header.refresh': 'Refresh',
        'header.notify': 'Desktop notifications',
        'header.notifyOn': 'Desktop notifications on',
        'header.intercept': 'Console approvals',
        'header.interceptOn': 'Console approvals on',
        'header.hive': 'Honeycomb view',
        'header.list': 'Card list view',
        'header.deck': 'Task deck',
        'header.usage': 'Usage',
        'header.offline': 'offline',
        'header.runtimes': '{count} runtimes',
        'header.pending': '{count} pending',
        'stats.running': 'Running',
        'stats.pending': 'Pending',
        'stats.sessions': 'Sessions',
        'credits.today': 'Today {n}',
        'credits.week': '7-day {n}',
        'credits.total': 'All-time {n}',
        'deck.title': 'Dispatch a task',
        'deck.hint': 'Harness and Axon report back when the task lands; the local agent apps are driven by UI scripting and submit blind.',
        'deck.runtime': 'Runtime',
        'deck.prompt': 'Task prompt',
        'deck.send': 'Dispatch',
        'deck.sending': 'Dispatching…',
        'deck.sent': 'Task dispatched.',
        'deck.sendFailed': 'Dispatch failed: {error}',
        'deck.fireNote': 'Submits through UI scripting; no completion feedback.',
        'deck.active': 'Active tasks',
        'deck.activeEmpty': 'No active tasks.',
        'deck.history': 'Task history',
        'deck.tasksEmpty': 'No finished tasks yet.',
        'deck.result': 'Result',
        'deck.unknownError': 'Unknown error',
        'deck.chainRunStatus': '{name} · {done}/{total} steps (interrupted)',
        'deck.chainRunDone': '{name} · {done}/{total} steps',
        'deck.clear': 'Clear finished',
        'deck.chains': 'Chains',
        'deck.chainsEmpty': 'No chains yet. A chain hands each step\u2019s answer to the next as {prev}.',
        'deck.newChain': 'New chain',
        'deck.chainName': 'Chain name',
        'deck.stepRuntime': 'Runtime',
        'deck.stepPrompt': 'Prompt ({input} = the chain\u2019s ask, {prev} = last step\u2019s answer)',
        'deck.removeStep': 'Remove step {n}',
        'deck.moveStepUp': 'Move step {n} up',
        'deck.moveStepDown': 'Move step {n} down',
        'deck.duplicateStep': 'Duplicate step {n}',
        'deck.addStep': 'Add step',
        'deck.runChain': 'Run chain',
        'deck.chainInput': 'Input for the chain',
        'deck.save': 'Save',
        'deck.cancel': 'Cancel',
        'deck.edit': 'Edit',
        'deck.delete': 'Delete',
        'deck.saved': 'Saved.',
        'deck.deleted': 'Deleted.',
        'deck.runFailed': 'Could not run: {error}',
        'deck.automations': 'Schedules',
        'deck.autosEmpty': 'No automations yet. An automation re-dispatches a task or a chain on a fixed interval.',
        'deck.newAutomation': 'New automation',
        'deck.autoName': 'Name',
        'deck.autoInterval': 'Interval (minutes)',
        'deck.autoTarget': 'Target',
        'deck.autoMode.task': 'Single task',
        'deck.autoMode.chain': 'Chain',
        'deck.autoInput': 'Input for the chain',
        'deck.autoEnabled': 'Enabled',
        'deck.autoDisabled': 'Paused',
        'deck.autoRan': 'Last run {when}',
        'deck.openSession': 'Open session',
        'task.pending': 'Queued',
        'task.running': 'Running',
        'task.waiting': 'Waiting for approval',
        'task.done': 'Done',
        'task.failed': 'Failed',
        'task.sent': 'Sent',
        'task.step': 'step {n}/{total}',
        'usage.title': 'Local usage',
        'usage.runtimeTitle': 'Local usage · {name}',
        'usage.hint': 'Local readings grouped by unit. Different units are not added together.',
        'usage.none': 'No local usage data.',
        'usage.credits': 'Credits',
        'usage.tokens': 'Tokens',
        'usage.session': 'Current or recent session',
        'usage.period.today': 'Today',
        'usage.period.week': '7 days',
        'usage.period.total': 'All time',
        'usage.untyped': 'Readings without a reported unit',
        'usage.noData': 'No data',
        'approval.title': 'Needs your approval',
        'approval.deckWaiting': '{count} task deck approvals pending',
        'approval.openDeck': 'Open task deck',
        'hive.modes': 'Honeycomb display',
        'hive.state': 'State',
        'hive.usage': 'Usage',
        'hive.hint': 'Pick a cell to open that runtime\u2019s card.',
        'hive.usageHint': 'Pick a cell to see that runtime\u2019s usage readings.',
        'activity.title': 'Recent activity',
        'activity.empty': 'No activity recorded yet.',
        'activity.newSession': 'new session',
        'approval.review': 'Review',
        'approval.dismiss': 'Dismiss',
        'approval.allowOnce': 'Allow once',
        'approval.reject': 'Reject',
        'approval.openSession': 'Open session',
        'approval.none': 'No pending approvals.',
        'runtime.open': 'Open',
        'runtime.interrupt': 'Stop',
        'runtime.sessions': '{count} sessions',
        'runtime.heartbeat': 'live',
        'runtime.noData': 'Process running — no readable session state.',
        'runtime.noActive': 'No active session.',
        'runtime.progress': '{done}/{total} tasks',
        'runtime.notInstalled': 'Not installed',
        'tokens': 'Tokens',
        'approval.pendingSession': 'DeepSeek Harness session',
        'status.running': 'Running',
        'status.idle': 'Idle',
        'status.waiting': 'Waiting',
        'status.error': 'Error',
        'status.absent': 'Not installed',
        'status.stopped': 'Stopped',
        'credentials.nav': 'Agent credentials',
        'credentials.title': 'Agent credentials',
        'credentials.hint': 'Store a third-party agent app API key in the DSH credential store, bind it to a runtime and record its purpose. The secret goes to ~/.dsh/.credentials.yaml; the panel only shows its name and state.',
        'credentials.add': 'Add API key',
        'credentials.name': 'Name',
        'credentials.namePlaceholder': 'e.g. WorkBuddy sync token',
        'credentials.agent': 'Agent',
        'credentials.purpose': 'Purpose',
        'credentials.purposePlaceholder': 'What this key is used for',
        'credentials.secret': 'API key',
        'credentials.secretPlaceholder': 'Paste the key (stored in the DSH credential store)',
        'credentials.cancel': 'Cancel',
        'credentials.confirm': 'Save',
        'credentials.invoke': 'Call',
        'credentials.url': 'URL',
        'credentials.method': 'Method',
        'credentials.body': 'Body',
        'credentials.send': 'Send',
        'credentials.fullOutput': 'Full output (up to 200 KB)',
        'axon.ready': 'Connected',
        'axon.notReady': 'Not configured',
        'axon.needCredential': 'Add an API key in Settings → 凭据管理 with its Agent field set to axon, then come back.',
        'axon.needAgentId': 'Enter the Agent UUID and save.',
        'axon.teamIdPlaceholder': 'Agent UUID',
        'axon.baseUrlPlaceholder': 'https://api.aiops.anchnet.com',
        'axon.save': 'Save',
        'axon.configSaved': 'Saved.',
        'axon.taskPlaceholder': 'Your instruction to the Axon agent…',
        'axon.taskLabel': 'Instruction',
        'dispatch.action': 'Send task',
        'dispatch.label': 'Task for {name}',
        'dispatch.placeholder': 'Type a task and press Send — it is typed into the app.',
        'dispatch.send': 'Send',
        'dispatch.cancel': 'Cancel',
        'dispatch.sending': 'Sending…',
        'dispatch.sent': 'Task sent to {name}. Check the app — it needs Accessibility permission to type.',
        'dispatch.failed': 'Could not send the task to {name}.',
        'axon.send': 'Send',
        'axon.sending': 'Sending…',
        'axon.resume': 'Resume last',
        'axon.session': 'Session',
        'axon.failed': 'Call failed',
        'axon.approval': 'Waiting on approval:',
        'axon.approve': 'Approve',
        'axon.deny': 'Deny',
        'axon.cancel': 'Cancel',
        'axon.cancelled': 'Cancelled.',
        'credentials.sending': 'Sending…',
        'credentials.urlRequired': 'Enter a URL first.',
        'credentials.callFailed': 'Call failed',
        'preset.directory': 'Directory',
        'preset.register': 'Register',
        'preset.task': 'Send task',
        'preset.result': 'Result',
        'preset.invoke': 'Send task (SSE)',
        'credentials.headers': 'Custom headers',
        'credentials.empty': 'No API keys stored yet.',
        'credentials.loading': 'Loading…',
        'credentials.configured': 'configured',
        'credentials.missing': 'missing',
        'credentials.remove': 'Delete',
        'credentials.required': 'Name and API key are both required.',
        'credentials.failed': 'Could not save the credential.',
        'names.nav': 'Agent names',
        'names.title': 'Agent names',
        'names.hint': 'Give each runtime your own name; the console and the credential page use it. Leave the field empty to restore the default.',
        'names.save': 'Save',
        'names.saved': 'Saved.',
        'names.failed': 'Could not save the name.',
        'names.aliased': 'default: {builtin}',
        'credentials.agentPlaceholder': 'Pick a runtime or type a custom name',
        'session.running': 'Running',
        'session.idle': 'Idle',
        'session.working': 'Working',
        'session.completed': 'Completed',
        'session.error': 'Error',
        'session.waiting': 'Waiting',
        'session.archived': 'Archived',
        'session.unknown': 'Unknown',
        'empty.title': 'No agent runtimes found',
        'empty.body': 'Install WorkBuddy, CodeBuddy CN, Codex++, Cursor or DeepSeek Harness to see them here.',
        'time.justNow': 'just now',
        'time.minutes': '{count}m ago',
        'time.hours': '{count}h ago',
        'time.days': '{count}d ago',
        'notify.title': 'Agent approval needed',
        'notify.body': '{runtime}: {reason}',
        'notify.enabled': 'Desktop notifications enabled',
        'notify.denied': 'Desktop notifications were blocked by the browser',
        'notify.unsupported': 'This browser does not support desktop notifications',
        'action.opened': 'Opened {name}',
        'action.openFailed': 'Could not open {name}',
        'action.interrupted': 'Stop requested for {name}',
        'action.interruptFailed': 'Could not stop {name}',
        'action.interruptUnsupported': 'This runtime cannot be stopped from the console',
        'action.interceptOn': 'Console approvals enabled — DSH approvals will be decided here',
        'action.interceptOff': 'Console approvals disabled — DSH approvals use the normal prompt',
        'action.decisionFailed': 'Could not submit the decision to {name}',
        'action.decisionSent': 'Decision sent to {name}',
        'approval.needsAccessibility': 'Grant DeepSeek Harness Accessibility permission in System Settings to decide these approvals from the panel.',
        'reminder.title': 'Approval needed',
      },
      zh: {
        panel: '代理运行时',
        description: '本机主流 Agent 运行时统一控制台，审批请求即时提醒。',
        'header.refresh': '刷新',
        'header.notify': '桌面通知',
        'header.notifyOn': '桌面通知已开启',
        'header.intercept': '控制台审批',
        'header.interceptOn': '控制台审批已开启',
        'header.hive': '蜂巢视图',
        'header.list': '列表视图',
        'header.deck': '任务台',
        'header.usage': '用量',
        'header.offline': '离线',
        'header.runtimes': '{count} 个运行时',
        'header.pending': '{count} 项待处理',
        'stats.running': '运行中',
        'stats.pending': '待处理',
        'stats.sessions': '会话',
        'credits.today': '今日 {n}',
        'credits.week': '7日 {n}',
        'credits.total': '累计 {n}',
        'deck.title': '派发任务',
        'deck.hint': 'Harness 和 Axon 会回报结果；本地 agent 应用走界面脚本提交，无完成反馈。',
        'deck.runtime': '运行时',
        'deck.prompt': '任务内容',
        'deck.send': '派发',
        'deck.sending': '派发中…',
        'deck.sent': '任务已派发。',
        'deck.sendFailed': '派发失败：{error}',
        'deck.fireNote': '通过界面脚本提交，无完成反馈。',
        'deck.active': '进行中的任务',
        'deck.activeEmpty': '没有进行中的任务。',
        'deck.history': '任务历史',
        'deck.tasksEmpty': '没有已结束的任务。',
        'deck.result': '结果',
        'deck.unknownError': '未知错误',
        'deck.chainRunStatus': '{name} · {done}/{total} 步（中断）',
        'deck.chainRunDone': '{name} · {done}/{total} 步',
        'deck.clear': '清除已结束',
        'deck.chains': '接力链',
        'deck.chainsEmpty': '还没有接力链。链会把上一步的回答作为 {prev} 传给下一步。',
        'deck.newChain': '新建链',
        'deck.chainName': '链名称',
        'deck.stepRuntime': '运行时',
        'deck.stepPrompt': '提示词（{input} = 链的输入，{prev} = 上一步回答）',
        'deck.removeStep': '移除步骤 {n}',
        'deck.moveStepUp': '上移步骤 {n}',
        'deck.moveStepDown': '下移步骤 {n}',
        'deck.duplicateStep': '复制步骤 {n}',
        'deck.addStep': '添加步骤',
        'deck.runChain': '运行链',
        'deck.chainInput': '链输入',
        'deck.save': '保存',
        'deck.cancel': '取消',
        'deck.edit': '编辑',
        'deck.delete': '删除',
        'deck.saved': '已保存。',
        'deck.deleted': '已删除。',
        'deck.runFailed': '无法运行：{error}',
        'deck.automations': '定时任务',
        'deck.autosEmpty': '还没有自动化。自动化按固定间隔重新派发一个任务或一条链。',
        'deck.newAutomation': '新建自动化',
        'deck.autoName': '名称',
        'deck.autoInterval': '间隔（分钟）',
        'deck.autoTarget': '目标',
        'deck.autoMode.task': '单任务',
        'deck.autoMode.chain': '接力链',
        'deck.autoInput': '链输入',
        'deck.autoEnabled': '已启用',
        'deck.autoDisabled': '已暂停',
        'deck.autoRan': '上次运行 {when}',
        'deck.openSession': '打开会话',
        'task.pending': '排队中',
        'task.running': '运行中',
        'task.waiting': '等待审批',
        'task.done': '已完成',
        'task.failed': '失败',
        'task.sent': '已提交',
        'task.step': '步骤 {n}/{total}',
        'usage.title': '本地用量',
        'usage.runtimeTitle': '本地用量 · {name}',
        'usage.hint': '按单位展示本地读数，不合计不同单位的用量。',
        'usage.none': '暂无本地用量数据。',
        'usage.credits': '积分',
        'usage.tokens': '令牌',
        'usage.session': '当前或最近的会话',
        'usage.period.today': '今日',
        'usage.period.week': '7 日',
        'usage.period.total': '累计',
        'usage.untyped': '未标明单位的读数',
        'usage.noData': '暂无数据',
        'approval.title': '需要你审批',
        'approval.deckWaiting': '任务台有 {count} 项待审批',
        'approval.openDeck': '打开任务台',
        'hive.modes': '蜂巢显示内容',
        'hive.state': '状态',
        'hive.usage': '用量',
        'hive.hint': '点击蜂巢格展开对应运行时的卡片。',
        'hive.usageHint': '点击蜂巢格查看对应运行时的用量读数。',
        'activity.title': '最近动态',
        'activity.empty': '暂无动态。',
        'activity.newSession': '新会话',
        'approval.review': '去处理',
        'approval.dismiss': '忽略',
        'approval.allowOnce': '允许一次',
        'approval.reject': '拒绝',
        'approval.openSession': '打开会话',
        'approval.none': '暂无待审批事项。',
        'runtime.open': '打开',
        'runtime.interrupt': '停止',
        'runtime.sessions': '{count} 个会话',
        'runtime.heartbeat': '活跃',
        'runtime.noData': '进程运行中 — 暂无可读的会话状态。',
        'runtime.noActive': '无活跃会话。',
        'runtime.progress': '待办 {done}/{total}',
        'runtime.notInstalled': '未安装',
        'tokens': '令牌',
        'approval.pendingSession': 'DeepSeek Harness 会话',
        'status.running': '运行中',
        'status.idle': '空闲',
        'status.waiting': '等待中',
        'status.error': '异常',
        'status.absent': '未安装',
        'status.stopped': '已停止',
        'credentials.nav': '凭据管理',
        'credentials.title': 'Agent 凭据',
        'credentials.hint': '把第三方 Agent 应用的 API Key 存进 DSH 凭证库，绑定到对应运行时并记录用途。密钥写入 ~/.dsh/.credentials.yaml，面板只显示名称和状态。',
        'credentials.add': '新增 API Key',
        'credentials.name': '名称',
        'credentials.namePlaceholder': '例如 WorkBuddy 同步令牌',
        'credentials.agent': 'Agent',
        'credentials.purpose': '用途',
        'credentials.purposePlaceholder': '描述这个 key 用来做什么',
        'credentials.secret': 'API Key',
        'credentials.secretPlaceholder': '粘贴密钥（存入 DSH 凭证库）',
        'credentials.cancel': '取消',
        'credentials.confirm': '确认',
        'credentials.invoke': '调用',
        'credentials.url': 'URL',
        'credentials.method': '方法',
        'credentials.body': '请求体',
        'credentials.send': '发送',
        'credentials.fullOutput': '完整输出（最多 200 KB）',
        'axon.ready': '已连接',
        'axon.notReady': '未配置',
        'axon.needCredential': '请先在 设置 → 凭据管理 里新增一个 API Key，Agent 填 axon，然后回到这里。',
        'axon.needAgentId': '填写 Agent UUID 后保存。',
        'axon.teamIdPlaceholder': 'Agent UUID',
        'axon.baseUrlPlaceholder': 'https://api.aiops.anchnet.com',
        'axon.save': '保存',
        'axon.configSaved': '已保存。',
        'axon.taskPlaceholder': '给 Axon Agent 的指令…',
        'axon.taskLabel': '指令',
        'dispatch.action': '下发任务',
        'dispatch.label': '给 {name} 的任务',
        'dispatch.placeholder': '输入任务后点发送 —— 会替你打进应用里。',
        'dispatch.send': '发送',
        'dispatch.cancel': '取消',
        'dispatch.sending': '发送中…',
        'dispatch.sent': '已发给 {name}。需要辅助功能权限才能代输入。',
        'dispatch.failed': '无法发送任务给 {name}：需要给 /usr/bin/osascript 开启「辅助功能 + 自动化」权限。',
        'axon.send': '发送',
        'axon.sending': '发送中…',
        'axon.resume': '续接上次',
        'axon.session': 'Session',
        'axon.failed': '调用失败',
        'axon.approval': '等待审批：',
        'axon.approve': '批准',
        'axon.deny': '拒绝',
        'axon.cancel': '取消',
        'axon.cancelled': '已取消。',
        'credentials.sending': '发送中…',
        'credentials.urlRequired': '请先填写 URL。',
        'credentials.callFailed': '调用失败',
        'preset.directory': '看目录',
        'preset.register': '注册',
        'preset.task': '发任务',
        'preset.result': '查结果',
        'preset.invoke': '发任务 (SSE)',
        'credentials.headers': '自定义请求头',
        'credentials.empty': '还没有保存任何 API Key。',
        'credentials.loading': '加载中…',
        'credentials.configured': '已配置',
        'credentials.missing': '缺失',
        'credentials.remove': '删除',
        'credentials.required': '名称和 API Key 都是必填。',
        'credentials.failed': '保存凭证失败。',
        'names.nav': 'Agent 名称',
        'names.title': 'Agent 名称',
        'names.hint': '给每个运行时起一个自己的名字，看板和凭据页都会用它。留空则恢复默认。',
        'names.save': '保存',
        'names.saved': '已保存。',
        'names.failed': '保存名称失败。',
        'names.aliased': '默认：{builtin}',
        'credentials.agentPlaceholder': '选一个运行时，或直接输入自定义名称',
        'session.running': '运行中',
        'session.idle': '空闲',
        'session.working': '工作中',
        'session.completed': '已完成',
        'session.error': '异常',
        'session.waiting': '等待中',
        'session.archived': '已归档',
        'session.unknown': '未知',
        'empty.title': '未发现 Agent 运行时',
        'empty.body': '安装 WorkBuddy、CodeBuddy CN、Codex++、Cursor 或 DeepSeek Harness 后即可在此查看。',
        'time.justNow': '刚刚',
        'time.minutes': '{count} 分钟前',
        'time.hours': '{count} 小时前',
        'time.days': '{count} 天前',
        'notify.title': 'Agent 需要审批',
        'notify.body': '{runtime}：{reason}',
        'notify.enabled': '已开启桌面通知',
        'notify.denied': '浏览器拒绝了桌面通知权限',
        'notify.unsupported': '当前浏览器不支持桌面通知',
        'action.opened': '已打开 {name}',
        'action.openFailed': '无法打开 {name}',
        'action.interrupted': '已请求停止 {name}',
        'action.interruptFailed': '无法停止 {name}',
        'action.interruptUnsupported': '该运行时不支持从控制台停止',
        'action.interceptOn': '已开启控制台审批 — DSH 审批将在本面板处理',
        'action.interceptOff': '已关闭控制台审批 — DSH 审批走原有提示',
        'action.decisionFailed': '无法把决定提交给 {name}',
        'action.decisionSent': '已把决定发给 {name}',
        'approval.needsAccessibility': '在系统设置里给 /usr/bin/osascript 开启「辅助功能」，并在「自动化」里允许它控制 System Events，才能在这个面板里代点按钮。',
        'reminder.title': '需要审批',
      },
    };

    const CSS = `
.ar-root { flex: 1 1 auto; height: 100%; min-height: 0; min-width: 0; display: flex; flex-direction: column; background: color-mix(in srgb, var(--dsw-alias-label-primary) 3.2%, var(--dsw-alias-bg-base)); color: var(--dsw-alias-label-primary); font-size: 13px; }
.ar-root *, .ar-root *::before, .ar-root *::after { box-sizing: border-box; }
.ar-header { display: flex; align-items: center; gap: 8px 10px; flex-wrap: wrap; padding: 12px 16px; border-bottom: 1px solid var(--dsw-alias-border-l2); }
.ar-titleBlock { display: flex; flex-direction: column; gap: 1px; min-width: 0; flex: 1 1 auto; }
.ar-title { font-size: 15px; font-weight: 650; letter-spacing: -0.015em; }
.ar-meta { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.45; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ar-headerActions { margin-left: auto; display: flex; align-items: center; gap: 6px; flex: none; }
.ar-message { border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); border-radius: 8px; padding: 7px 10px; font-size: 12px; }
.ar-scroll { flex: 1 1 auto; min-height: 0; min-width: 0; overflow-y: auto; padding: 10px 12px 18px; display: flex; flex-direction: column; gap: 10px; container-type: inline-size; }
.ar-empty { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 34px 18px; text-align: center; color: var(--dsw-alias-label-secondary); }
.ar-emptyTitle { font-size: 14px; font-weight: 600; color: var(--dsw-alias-label-primary); }

.ar-iconBtn { appearance: none; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); border-radius: 8px; width: 28px; height: 28px; box-shadow: 0 1px 2px rgba(0,0,0,0.04); padding: 0; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; flex: none; font-size: 13px; line-height: 1; }
.ar-iconBtn:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.ar-iconBtn--on { background: var(--dsw-alias-brand-primary); border-color: transparent; color: #fff; }
.ar-iconBtn--on:hover { background: var(--dsw-alias-brand-primary); color: #fff; }
.ar-btn:focus-visible, .ar-iconBtn:focus-visible, .ar-linkBtn:focus-visible,
.ar-crField input:focus-visible, .ar-crField select:focus-visible, .ar-crField textarea:focus-visible,
.ar-crInlineInput:focus-visible, .ar-axonConfigRow input:focus-visible, .ar-axonComposer textarea:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px;
}
@media (forced-colors: active) {
  .ar-card, .ar-btn, .ar-iconBtn, .ar-approval, .ar-stat, .ar-toast { border: 1px solid CanvasText; }
  .ar-btn--primary, .ar-iconBtn--on { forced-color-adjust: none; }
}
@media (prefers-reduced-motion: no-preference) {
  .ar-card, .ar-toast, .ar-banner { transition: border-color 120ms ease, box-shadow 120ms ease, background-color 120ms ease; }
  .ar-card:hover { border-color: color-mix(in srgb, var(--dsw-alias-label-primary) 24%, transparent); box-shadow: 0 2px 4px rgba(0,0,0,0.06), 0 16px 32px -14px rgba(0,0,0,0.22); }
}

.ar-btn { appearance: none; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); border-radius: 6px; padding: 4px 9px; font: inherit; font-size: 12px; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; }
.ar-btn:hover { background: var(--dsw-alias-bg-layer-2); }
.ar-btn--primary { background: var(--dsw-alias-brand-primary); border-color: transparent; color: #fff; }
.ar-btn--primary:hover { filter: brightness(1.06); background: var(--dsw-alias-brand-primary); }
.ar-btn--icon { padding: 4px 6px; }
.ar-btn:disabled { opacity: 0.55; cursor: default; }

.ar-approvals { display: flex; flex-direction: column; gap: 8px; }
.ar-approval { border: 1px solid var(--dsw-alias-state-warn-primary); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, var(--dsw-alias-bg-layer-1)); border-radius: 9px; padding: 9px 10px; }
.ar-approvalHead { display: flex; align-items: flex-start; gap: 8px; }
.ar-approvalIcon { color: var(--dsw-alias-state-warn-primary); font-size: 14px; line-height: 1.35; }
.ar-approvalText { min-width: 0; flex: 1 1 auto; }
.ar-approvalTitle { font-weight: 600; font-size: 12.5px; }
.ar-approvalReason { color: var(--dsw-alias-label-secondary); font-size: 12px; margin-top: 1px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ar-approvalTime { color: var(--dsw-alias-label-secondary); font-size: 11.5px; flex: none; }
.ar-approvalActions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }

.ar-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
@media (max-width: 300px) { .ar-stats { grid-template-columns: 1fr; } }

/* Honeycomb view. Pointy-top hexagons tessellate when alternate rows shift by
   half a cell plus the gap, and every row overlaps the previous one by a
   quarter of the cell height. The clipped frame under each hex carries the
   status ring; text sits on the same bg-layer-1 fill as the cards, so the
   panel's existing contrast decisions keep holding.

   The overlap makes the rectangular buttons interlock, so a later row's
   button would swallow clicks aimed at the visible tip of the row above it.
   The button therefore ignores the pointer entirely and its clipped frame —
   the hexagon itself — takes the hit, bubbling back up to the button.

   Rows align to the left and only the whole comb centres. Centring each row
   as well shifts a short row by its own midpoint, which lands its hexes on
   the tips of the row above instead of between them — the hexagons then
   overlap, and a click on a tip opened the runtime below it. */
.ar-hive { --hex-w: 124px; --hex-h: 143px; display: flex; flex-direction: column; align-items: flex-start; width: fit-content; max-width: 100%; margin: 0 auto; padding: 6px 0 4px; }
.ar-hiveRow { display: flex; gap: 4px; }
.ar-hiveRow + .ar-hiveRow { margin-top: calc(var(--hex-h) * -0.25); }
.ar-hiveRow:nth-child(even) { margin-left: calc((var(--hex-w) + 4px) / 2); }
/* Wrap below the width the widest row (four cells plus the even-row indent)
   actually needs, measured on the panel itself — a viewport media query would
   test the window, not the column the panel lives in. */
@container (max-width: 580px) {
  .ar-hive { flex-flow: row wrap; justify-content: center; gap: 4px; }
  .ar-hiveRow { display: contents; }
}
.ar-hexBtn { appearance: none; width: var(--hex-w); height: var(--hex-h); padding: 0; border: 0; background: none; cursor: pointer; flex: none; position: relative; pointer-events: none; }
.ar-hexBtn:focus-visible { outline: 2px solid var(--dsw-alias-label-primary); outline-offset: 3px; z-index: 1; }
.ar-hexFrame { width: 100%; height: 100%; clip-path: polygon(50% 0, 100% 25%, 100% 75%, 50% 100%, 0 75%, 0 25%); background: var(--dsw-alias-border-l2); display: flex; pointer-events: auto; cursor: pointer; }
.ar-hexFrame:hover .ar-hex { background: var(--dsw-alias-bg-layer-2); }
.ar-hexFrame--running { background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 65%, var(--dsw-alias-border-l2)); }
.ar-hexFrame--waiting { background: var(--dsw-alias-state-warn-primary); }
.ar-hexFrame--error { background: var(--dsw-alias-state-error-primary); }
.ar-hexFrame--stopped { background: var(--dsw-alias-state-idle-primary); }
.ar-hexBtn--on .ar-hexFrame { background: var(--dsw-alias-brand-primary); }
.ar-hex { flex: 1 1 auto; margin: 2.5px; clip-path: polygon(50% 0, 100% 25%, 100% 75%, 50% 100%, 0 75%, 0 25%); background: var(--dsw-alias-bg-layer-1); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 5px; padding: 16px 20px; min-width: 0; }
.ar-hexName { font-weight: 650; font-size: 12px; line-height: 1.2; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ar-hexMeta { color: var(--dsw-alias-label-secondary); font-size: 11.5px; line-height: 1.25; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ar-hexWarn { color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 52%, var(--dsw-alias-label-primary)); font-weight: 650; }
.ar-hiveWrap { display: flex; flex-direction: column; gap: 10px; }
.ar-hiveModes { display: flex; justify-content: center; gap: 6px; flex-wrap: wrap; }
.ar-hiveHint { color: var(--dsw-alias-label-secondary); font-size: 12px; text-align: center; padding: 6px 0 2px; }
.ar-stat { border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); padding: 9px 12px; display: flex; flex-direction: column; gap: 2px; min-width: 0; box-shadow: 0 1px 2px rgba(0,0,0,0.04); }
.ar-statLabel { color: var(--dsw-alias-label-secondary); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ar-statValue { font-size: 20px; font-weight: 650; line-height: 1.15; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
/* Success green reads as a status colour but fails WCAG AA as text on white
     (2.28:1). Darken it toward label-primary for anything rendered as text; the
     raw token stays for non-text uses (dots) where contrast rules do not apply. */
    .ar-statValue--ok { color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 52%, var(--dsw-alias-label-primary)); }
.ar-statValue--warn { color: var(--dsw-alias-state-warn-primary); }

.ar-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); gap: 12px; align-items: stretch; }
.ar-card { border: 1px solid var(--dsw-alias-border-l2); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); display: flex; flex-direction: column; min-width: 0; overflow: hidden; height: 100%; box-shadow: 0 1px 2px rgba(0,0,0,0.05), 0 10px 24px -14px rgba(0,0,0,0.18); }
.ar-card--absent { opacity: 0.55; }
.ar-card--error { border-color: var(--dsw-alias-state-error-primary); }
.ar-card--waiting { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 55%, var(--dsw-alias-border-l1)); }
.ar-cardHead { display: flex; align-items: center; gap: 9px; padding: 12px 12px 0; min-width: 0; }
.ar-badge { width: 24px; height: 24px; border-radius: 7px; flex: none; display: inline-flex; align-items: center; justify-content: center; color: #fff; font-size: 11px; font-weight: 700; }
.ar-cardName { font-weight: 600; font-size: 13px; flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ar-cardBody { padding: 8px 12px 10px; display: flex; flex-direction: column; gap: 4px; min-width: 0; flex: 1 1 auto; }
.ar-cardTitle { font-size: 13px; font-weight: 550; line-height: 1.35; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.ar-cardMeta { color: var(--dsw-alias-label-secondary); font-size: 11.5px; display: flex; flex-wrap: wrap; gap: 2px 8px; min-width: 0; }
.ar-cardMeta span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.ar-cardFoot { display: flex; align-items: center; gap: 2px; padding: 0 8px 9px; min-width: 0; }
.ar-spacer { flex: 1 1 auto; }
/* min-height 24px keeps the compact action row above the WCAG 2.5.8 minimum
     target size; padding alone left these at 22px. */
    .ar-linkBtn { appearance: none; border: none; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 11.5px; cursor: pointer; padding: 3px 7px; min-height: 24px; border-radius: 5px; display: inline-flex; align-items: center; gap: 3px; white-space: nowrap; }
.ar-linkBtn:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }

.ar-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; display: inline-block; }
.ar-dot--running { background: var(--dsw-alias-state-success-primary); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-success-primary) 18%, transparent); }
.ar-dot--waiting { background: var(--dsw-alias-state-warn-primary); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-warn-primary) 18%, transparent); }
.ar-dot--error { background: var(--dsw-alias-state-error-primary); }
.ar-dot--idle { background: var(--dsw-alias-state-idle-primary); }
.ar-dot--absent { background: transparent; border: 1.5px solid var(--dsw-alias-border-l2); }
.ar-dot--stopped { background: transparent; border: 1.5px solid var(--dsw-alias-state-idle-primary); }

.ar-pill { font-size: 11px; line-height: 1; padding: 3px 7px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.ar-pill--running { color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 52%, var(--dsw-alias-label-primary)); border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 45%, transparent); }
.ar-pill--waiting { color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 45%, var(--dsw-alias-label-primary)); border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 45%, transparent); }
.ar-pill--error { color: var(--dsw-alias-state-error-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 45%, transparent); }
.ar-pill--stopped { color: var(--dsw-alias-label-secondary); border-color: var(--dsw-alias-border-l1); }
.ar-count { font-size: 10.5px; font-weight: 650; min-width: 16px; height: 16px; padding: 0 5px; border-radius: 999px; background: var(--dsw-alias-state-warn-primary); color: #fff; display: inline-flex; align-items: center; justify-content: center; }

.ar-sessions { border-top: 1px solid var(--dsw-alias-border-l1); padding: 5px 6px 7px; display: flex; flex-direction: column; gap: 1px; max-height: 240px; overflow-y: auto; }
.ar-session { display: flex; align-items: center; gap: 7px; padding: 4px 6px; border-radius: 5px; cursor: pointer; min-width: 0; }
.ar-session:hover { background: var(--dsw-alias-bg-layer-2); }
.ar-sessionTitle { flex: 1 1 auto; min-width: 0; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ar-sessionMeta { color: var(--dsw-alias-label-secondary); font-size: 11px; flex: none; }
.ar-activity { border: 1px solid var(--dsw-alias-border-l2); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); margin-top: 2px; padding: 12px; display: flex; flex-direction: column; gap: 8px; box-shadow: 0 1px 2px rgba(0,0,0,0.04); }
.ar-sectionTitle { font-size: 12px; font-weight: 650; color: var(--dsw-alias-label-primary); letter-spacing: -0.005em; display: flex; align-items: center; gap: 6px; }
.ar-activityList { display: flex; flex-direction: column; gap: 1px; }
.ar-activityRow { display: flex; align-items: center; gap: 8px; padding: 5px 6px; border-radius: 6px; }
.ar-activityRow:hover { background: var(--dsw-alias-bg-layer-2); }
.ar-activityText { flex: 1 1 auto; min-width: 0; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ar-activityTime { color: var(--dsw-alias-label-secondary); font-size: 11px; flex: none; }

.ar-toastWrap { position: fixed; top: 18px; right: 18px; z-index: 9999; pointer-events: auto; }
.ar-toast { width: 320px; border: 1px solid var(--dsw-alias-state-warn-primary); background: var(--dsw-alias-bg-overlay); color: var(--dsw-alias-label-primary); border-radius: 11px; padding: 11px 12px; box-shadow: 0 12px 34px rgba(0,0,0,0.28); }
.ar-toastHead { display: flex; align-items: flex-start; gap: 8px; }
.ar-toastTitle { font-weight: 650; font-size: 13px; }
.ar-toastBody { color: var(--dsw-alias-label-secondary); font-size: 12px; margin-top: 2px; }
.ar-toastActions { display: flex; gap: 6px; margin-top: 9px; }
.ar-toastClose { margin-left: auto; }

`;

    const TOAST_CSS = `
.ar-toastWrap { position: fixed; top: 18px; right: 18px; z-index: 9999; pointer-events: auto; }
.ar-toast { width: 320px; border: 1px solid var(--dsw-alias-state-warn-primary); background: var(--dsw-alias-bg-overlay); color: var(--dsw-alias-label-primary); border-radius: 11px; padding: 11px 12px; box-shadow: 0 12px 34px rgba(0,0,0,0.28); font-family: inherit; }
.ar-toast *, .ar-toast *::before, .ar-toast *::after { box-sizing: border-box; }
.ar-toastHead { display: flex; align-items: flex-start; gap: 8px; }
.ar-toastTitle { font-weight: 650; font-size: 13px; }
.ar-toastBody { color: var(--dsw-alias-label-secondary); font-size: 12px; margin-top: 2px; }
.ar-toastActions { display: flex; gap: 6px; margin-top: 9px; }
.ar-toastClose { margin-left: auto; }
.ar-btn { appearance: none; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); border-radius: 6px; padding: 4px 9px; font: inherit; font-size: 12px; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; }
.ar-btn--primary { background: var(--dsw-alias-brand-primary); border-color: transparent; color: #fff; }
`;

    const DECK_CSS = `
.ar-deck { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.ar-deckSection { display: flex; flex-direction: column; gap: 10px; }
.ar-deckHeading { margin: 0; }
.ar-deckComposer { display: flex; flex-direction: column; gap: 10px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); border-radius: 10px; padding: 12px; }
.ar-deckBar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ar-deckFold { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); }
.ar-deckFold > summary { cursor: pointer; min-height: 32px; padding: 8px 12px; color: var(--dsw-alias-label-primary); font-weight: 650; overflow-wrap: anywhere; }
.ar-deckFold[open] > summary { border-bottom: 1px solid var(--dsw-alias-border-l1); }
.ar-deckFold > .ar-deckSection { padding: 10px 12px 12px; }
.ar-deckCount { margin-inline-start: 6px; color: var(--dsw-alias-label-secondary); font-weight: 400; }
.ar-taskList { display: flex; flex-direction: column; gap: 8px; list-style: none; margin: 0; padding: 0; }
.ar-taskRow { display: flex; align-items: flex-start; gap: 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); padding: 10px 12px; min-width: 0; }
.ar-taskMain { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.ar-taskHead { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ar-taskStatus { font-size: 11px; font-weight: 650; padding: 1px 7px; border-radius: 99px; border: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-secondary); }
.ar-taskStatus--done { border-color: var(--dsw-alias-state-success-primary); }
.ar-taskStatus--running { border-color: var(--dsw-alias-brand-primary); }
.ar-taskStatus--waiting { border-color: var(--dsw-alias-state-warn-primary); }
.ar-taskStatus--failed { border-color: var(--dsw-alias-state-error-primary); }
.ar-taskChain { color: var(--dsw-alias-label-secondary); font-size: 11px; overflow-wrap: anywhere; }
.ar-taskTime { color: var(--dsw-alias-label-secondary); font-size: 11px; margin-inline-start: auto; }
.ar-taskPrompt { font-size: 13px; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.ar-taskProgress { display: block; width: 100%; height: 4px; accent-color: var(--dsw-alias-brand-primary); }
.ar-chainProgress { display: flex; gap: 3px; margin-top: 6px; }
.ar-chainStep { flex: 1; height: 4px; border-radius: 2px; background: var(--dsw-alias-border-l2); }
.ar-chainStep--done { background: var(--dsw-alias-state-success-primary); }
.ar-chainStep--current { background: var(--dsw-alias-brand-primary); }
.ar-chainStep--stalled { background: var(--dsw-alias-state-warn-primary); }
.ar-taskRow--stalled { border-color: var(--dsw-alias-state-warn-primary); box-shadow: 0 0 0 1px var(--dsw-alias-state-warn-primary); }
.ar-chainRun { border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; padding: 6px 8px; margin-bottom: 8px; }
.ar-chainRun .ar-taskList { margin-top: 4px; }
.ar-taskDetails > summary { cursor: pointer; color: var(--dsw-alias-label-primary); font-size: 12px; line-height: 24px; overflow-wrap: anywhere; }
.ar-taskDetails[open] .ar-taskPreview { display: none; }
.ar-taskPreview { display: block; white-space: nowrap; text-overflow: ellipsis; overflow: hidden; color: var(--dsw-alias-label-secondary); line-height: 1.5; }
.ar-taskResult { margin: 4px 0; padding: 8px; border-radius: 6px; background: var(--dsw-alias-bg-layer-2); max-height: 18rem; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 12px; }
.ar-deck summary:focus-visible, .ar-taskResult:focus-visible, .ar-stepPrompt:focus-visible, .ar-deckBar select:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.ar-taskError { font-size: 12px; color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 45%, var(--dsw-alias-label-primary)); overflow-wrap: anywhere; }
.ar-usageRow { display: flex; align-items: flex-start; gap: 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); padding: 10px 12px; }
.ar-usageFigures { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 auto; }
.ar-usageReadings { display: grid; gap: 4px; margin: 3px 0 0; }
.ar-usageReadings > div { display: flex; flex-wrap: wrap; gap: 2px 12px; }
.ar-usageReadings dt { flex: 1 1 8rem; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.ar-usageReadings dd { margin: 0; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.ar-deck .ar-btn, .ar-hiveModes .ar-btn { min-height: 24px; }
.ar-deck .ar-crActions, .ar-deck .ar-crRow { flex-wrap: wrap; }
.ar-deck .ar-crRowMain { flex-basis: 8rem; }
.ar-deckBar select, .ar-stepPrompt { max-width: 100%; border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; padding: 6px 8px; }
.ar-stepPrompt { resize: vertical; }
`;

    const RUNTIME_BADGES = {
      workbuddy: { letter: 'W', color: '#0369A1' },
      codebuddy: { letter: 'B', color: '#C2410C' },
      codex: { letter: 'X', color: '#0F766E' },
      cursor: { letter: 'C', color: '#7C3AED' },
      dsh: { letter: 'D', color: '#2F6FED' },
      axon: { letter: 'A', color: '#A16207' },
      orca: { letter: 'O', color: '#155E75' },
      alma: { letter: 'M', color: '#9D174D' },
    };

    /* ---------------------------------------------------------------- */
    /* store                                                            */
    /* ---------------------------------------------------------------- */

    /**
     * A projection of the snapshot that the rendering actually depends on.
     * `now` is excluded because it advances every poll, and session activity
     * timestamps are bucketed to the minute so an idle board produces the same
     * fingerprint and skips the re-render entirely.
     */
    function fingerprintOf(snapshot) {
      const bucket = (value) => (typeof value === 'number' ? Math.floor(value / 60000) : value);
      const sessionsOf = (runtime) => (Array.isArray(runtime.sessions) ? runtime.sessions : []).map((session) => ({
        sessionId: session.sessionId,
        title: session.title,
        status: session.status,
        model: session.model,
        cwd: session.cwd,
        at: bucket(session.lastActivityAt || session.updatedAt),
      }));
      return JSON.stringify({
        runtimes: (Array.isArray(snapshot.runtimes) ? snapshot.runtimes : []).map((runtime) => ({
          id: runtime.id,
          name: runtime.name,
          installed: runtime.installed,
          running: runtime.running,
          status: runtime.status,
          builtinName: runtime.builtinName,
          active: runtime.active === null || runtime.active === undefined ? null : {
            sessionId: runtime.active.sessionId,
            title: runtime.active.title,
            model: runtime.active.model,
            cwd: runtime.active.cwd,
            status: runtime.active.status,
            tokens: runtime.active.tokens,
            progress: runtime.active.progress,
            at: bucket(runtime.active.lastActivityAt || runtime.active.updatedAt),
          },
          sessions: sessionsOf(runtime),
          approvals: Array.isArray(runtime.approvals) ? runtime.approvals : [],
          extra: runtime.extra,
        })),
        approvals: snapshot.approvals,
        names: snapshot.names,
        intercept: snapshot.intercept,
        accessibility: snapshot.accessibility,
        activity: Array.isArray(snapshot.activity) ? snapshot.activity : [],
        tasks: (Array.isArray(snapshot.tasks) ? snapshot.tasks : []).map((task) => ({
          id: task.id,
          runtimeId: task.runtimeId,
          origin: task.origin,
          chainId: task.chainId,
          chainName: task.chainName,
          stepCount: task.stepCount,
          stepIndex: task.stepIndex,
          prompt: task.prompt,
          status: task.status,
          canDecide: task.canDecide,
          decisionNonce: task.decisionNonce,
          sessionId: task.sessionId,
          result: task.result,
          error: task.error,
          at: bucket(task.createdAt),
        })),
        chains: Array.isArray(snapshot.chains) ? snapshot.chains : [],
        automations: (Array.isArray(snapshot.automations) ? snapshot.automations : []).map((automation) => ({
          id: automation.id,
          name: automation.name,
          intervalMinutes: automation.intervalMinutes,
          enabled: automation.enabled,
          chainId: automation.chainId,
          runtimeId: automation.runtimeId,
          prompt: automation.prompt,
          input: automation.input,
          at: bucket(automation.lastRunAt),
        })),
      });
    }

    const store = {
      snapshot: { now: Date.now(), runtimes: [], approvals: [] },
      reminder: null,
      dismissed: new Set(),
      seen: new Set(),
      message: null,
      notifyEnabled: false,
      listeners: new Set(),
      timer: undefined,
      reminderTimer: undefined,
      messageTimer: undefined,
      inFlight: false,
      fingerprint: undefined,
      lastRenderAt: 0,

      start() {
        if (this.timer !== undefined) return;
        void this.refresh();
        this.timer = setInterval(() => { void this.refresh(); }, POLL_MS);
      },
      stop() {
        if (this.timer !== undefined) {
          clearInterval(this.timer);
          this.timer = undefined;
        }
      },
      subscribe(fn) {
        this.listeners.add(fn);
        return () => { this.listeners.delete(fn); };
      },
      emit() {
        for (const fn of Array.from(this.listeners)) {
          try { fn(); } catch { /* a dead listener must not break the rest */ }
        }
      },
      async refresh() {
        if (this.inFlight) return;
        this.inFlight = true;
        try {
          const response = await fetch(`${API}/snapshot`, { cache: 'no-store' });
          if (!response.ok) throw new Error(`http-${response.status}`);
          const snapshot = await response.json();
          // A poll that changed nothing must not re-render the whole board; the
          // host only sends volatile timestamps when a session is really active.
          const fingerprint = fingerprintOf(snapshot);
          const changed = fingerprint !== this.fingerprint;
          if (changed) {
            this.fingerprint = fingerprint;
            this.apply(snapshot);
          } else if (this.snapshot !== null && typeof this.snapshot === 'object') {
            this.snapshot.now = snapshot.now;
          }
          const age = Date.now() - (this.snapshot !== null && typeof this.snapshot === 'object' ? this.snapshot.now : 0);
          if (changed || age > POLL_MS * 6) {
            this.lastRenderAt = Date.now();
            this.emit();
          }
        } catch {
          // Keep the last good snapshot; the header shows the age.
        } finally {
          this.inFlight = false;
        }
      },
      apply(snapshot) {
        const approvals = Array.isArray(snapshot.approvals) ? snapshot.approvals : [];
        const fresh = approvals.filter((row) => row !== null && typeof row === 'object' && !this.seen.has(row.approvalId) && !this.dismissed.has(row.approvalId));
        for (const row of approvals) {
          if (row !== null && typeof row === 'object' && typeof row.approvalId === 'string') this.seen.add(row.approvalId);
        }
        if (fresh.length > 0) {
          this.reminder = fresh[fresh.length - 1];
          this.fireNotification(this.reminder);
          if (this.reminderTimer !== undefined) clearTimeout(this.reminderTimer);
          this.reminderTimer = setTimeout(() => {
            this.reminderTimer = undefined;
            this.reminder = null;
            this.emit();
          }, REMINDER_MS);
        }
        this.snapshot = snapshot;
      },
      dismiss(approvalId) {
        if (typeof approvalId === 'string') this.dismissed.add(approvalId);
        if (this.reminder !== null && this.reminder.approvalId === approvalId) {
          this.reminder = null;
          if (this.reminderTimer !== undefined) {
            clearTimeout(this.reminderTimer);
            this.reminderTimer = undefined;
          }
        }
        this.emit();
      },
      clearReminder() {
        this.reminder = null;
        if (this.reminderTimer !== undefined) {
          clearTimeout(this.reminderTimer);
          this.reminderTimer = undefined;
        }
        this.emit();
      },
      showMessage(text) {
        this.message = text;
        if (this.messageTimer !== undefined) clearTimeout(this.messageTimer);
        this.messageTimer = setTimeout(() => {
          this.messageTimer = undefined;
          this.message = null;
          this.emit();
        }, 4000);
        this.emit();
      },
      async sendAction(action, runtimeId, sessionId, extra) {
        try {
          const response = await fetch(`${API}/action`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              action,
              runtimeId,
              sessionId,
              ...(extra !== null && typeof extra === 'object' ? extra : {}),
            }),
          });
          return await response.json();
        } catch (error) {
          return { ok: false, error: error !== null && typeof error === 'object' && error.message ? error.message : String(error) };
        }
      },
      async enableNotifications() {
        if (typeof Notification === 'undefined') {
          this.showMessage(t('notify.unsupported'));
          return false;
        }
        if (Notification.permission === 'granted') {
          this.notifyEnabled = true;
          this.showMessage(t('notify.enabled'));
          this.emit();
          return true;
        }
        if (Notification.permission === 'denied') {
          this.showMessage(t('notify.denied'));
          return false;
        }
        try {
          const permission = await Notification.requestPermission();
          if (permission === 'granted') {
            this.notifyEnabled = true;
            this.showMessage(t('notify.enabled'));
            this.emit();
            return true;
          }
          this.showMessage(t('notify.denied'));
          return false;
        } catch {
          this.showMessage(t('notify.denied'));
          return false;
        }
      },
      fireNotification(approval) {
        if (!this.notifyEnabled) return;
        if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
        try {
          const body = t('notify.body', { runtime: approval.runtimeName, reason: approval.reason });
          const notification = new Notification(t('notify.title'), { body, tag: approval.approvalId });
          notification.onclick = () => {
            window.focus();
            this.clearReminder();
          };
        } catch {
          // Notifications are best-effort.
        }
      },
    };

    try {
      store.notifyEnabled = localStorage.getItem(NOTIFY_KEY) === '1';
    } catch {
      store.notifyEnabled = false;
    }

    function useStore() {
      const [tick, setTick] = useState(0);
      useEffect(() => store.subscribe(() => setTick((value) => value + 1)), []);
      void tick;
      return store;
    }

    function useNow(intervalMs) {
      const [now, setNow] = useState(() => Date.now());
      useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), intervalMs);
        return () => clearInterval(timer);
      }, [intervalMs]);
      return now;
    }

    /* ---------------------------------------------------------------- */
    /* helpers                                                          */
    /* ---------------------------------------------------------------- */

    function formatRelative(timestamp, now) {
      if (typeof timestamp !== 'number' || timestamp <= 0) return '';
      const diff = Math.max(0, now - timestamp);
      const minutes = Math.floor(diff / 60000);
      if (minutes < 1) return t('time.justNow');
      if (minutes < 60) return t('time.minutes', { count: minutes });
      const hours = Math.floor(minutes / 60);
      if (hours < 24) return t('time.hours', { count: hours });
      return t('time.days', { count: Math.floor(hours / 24) });
    }

    function formatTokens(count) {
      if (typeof count !== 'number' || count <= 0) return '';
      if (count >= 1000000) return `${(count / 1000000).toFixed(1)}M`;
      if (count >= 1000) return `${Math.round(count / 1000)}k`;
      return String(count);
    }

    /** Credits stay exact below a hundred and compress above a thousand. */
    function formatCredits(value) {
      if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return '';
      if (value >= 1000) return `${(value / 1000).toFixed(1)}k`;
      if (value >= 100) return String(Math.round(value));
      return value.toFixed(1);
    }

    /** Only WorkBuddy writes its credit spend to a file the host can read. */
    function creditUseOf(runtime) {
      const extra = runtime !== null && typeof runtime === 'object' && runtime.extra !== null && typeof runtime.extra === 'object' ? runtime.extra : null;
      return extra !== null && extra.creditUse !== null && typeof extra.creditUse === 'object' ? extra.creditUse : null;
    }

    /** Orca meters its providers in extra.usage; feature names stay verbatim. */
    function usageOf(runtime) {
      const extra = runtime !== null && typeof runtime === 'object' && runtime.extra !== null && typeof runtime.extra === 'object' ? runtime.extra : null;
      const usage = extra !== null && Array.isArray(extra.usage) ? extra.usage : [];
      return usage.filter((entry) => entry !== null && typeof entry === 'object'
        && typeof entry.provider === 'string'
        && typeof entry.feature === 'string'
        && Number.isFinite(entry.used));
    }

    function usageGroupsOf(runtime) {
      const groups = new Map();
      const put = (id, label, reading, compact, cellLabel = label) => {
        if (!groups.has(id)) groups.set(id, { id, label, readings: [], compact, cellLabel });
        groups.get(id).readings.push(reading);
      };
      const credits = creditUseOf(runtime);
      if (credits !== null) {
        for (const [key, amount] of Object.entries({ today: credits.today, week: credits.week, total: credits.total })) {
          if (!Number.isFinite(amount)) continue;
          // Translation keys preserve the periods (never sum across windows).
          put('credits', t('usage.credits'), { label: t(`usage.period.${key}`), amount },
            t(`credits.${key}`, { n: String(amount) }));
        }
      }
      const tokens = runtime.active && runtime.active.tokens;
      if (Number.isFinite(tokens) && tokens > 0) {
        put('tokens', t('usage.tokens'), { label: t('usage.session'), amount: tokens },
          formatTokens(tokens));
      }
      for (const entry of usageOf(runtime)) {
        const unit = typeof entry.unit === 'string' ? entry.unit.trim() : '';
        // Orca's readings currently have no unit. Do not assume that they are
        // tokens, percentages, or credits (not even for numeric feature IDs).
        put(unit ? `reported:${unit}` : 'untyped', unit || t('usage.untyped'),
          { label: `${entry.provider} · ${entry.feature}`, amount: entry.used }, String(entry.used), unit || entry.feature);
      }
      return [...groups.values()];
    }

    function runtimeStatusKey(status) {
      if (status === 'working') return 'running';
      if (status === 'running' || status === 'waiting' || status === 'error' || status === 'absent' || status === 'stopped') return status;
      return 'idle';
    }

    function sessionStatusKey(status) {
      if (status === 'pending') return 'waiting';
      if (status === 'running' || status === 'idle' || status === 'working' || status === 'completed'
        || status === 'error' || status === 'waiting' || status === 'archived') return status;
      return 'unknown';
    }

    function shortTitle(title, fallback) {
      if (typeof title === 'string' && title !== '') return title;
      return fallback;
    }

    /* ---------------------------------------------------------------- */
    /* components                                                       */
    /* ---------------------------------------------------------------- */

    function StatusDot({ status }) {
      return h('span', { className: `ar-dot ar-dot--${runtimeStatusKey(status)}` });
    }

    function Pill({ status }) {
      return h('span', { className: `ar-pill ar-pill--${runtimeStatusKey(status)}` }, t(`status.${runtimeStatusKey(status)}`));
    }

    function ShieldIcon(props) {
      const on = props.on === true;
      return h('svg', {
        width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round',
        strokeLinejoin: 'round', 'aria-hidden': true, style: { display: 'block' },
      }, [
        h('path', { d: 'M8 1.5l5.3 2.1v3.3c0 3.3-2.3 5.6-5.3 6.6-3-1-5.3-3.3-5.3-6.6V3.6z' }),
        on ? h('path', { d: 'M5.5 8.1l1.8 1.8 3.2-3.5' }) : null,
      ]);
    }

    function RuntimeBadge({ runtimeId }) {
      const badge = RUNTIME_BADGES[runtimeId] || { letter: '?', color: '#64748B' };
      return h('span', { className: 'ar-badge', style: { background: badge.color } }, badge.letter);
    }

    function PanelIcon(props) {
      const size = props.size || 16;
      const storeState = useStore();
      const count = (storeState.snapshot.approvals || []).filter((row) => !storeState.dismissed.has(row.approvalId)).length
        + waitingTaskCount(storeState.snapshot.tasks);
      return h('svg', {
        width: size, height: size, viewBox: '0 0 16 16', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round',
        strokeLinejoin: 'round', 'aria-hidden': true, style: { display: 'block' },
      }, [
        h('rect', { x: 1.7, y: 2.2, width: 12.6, height: 9.2, rx: 1.6 }),
        h('path', { d: 'M4.6 6.2h6.8M4.6 8.6h4.4' }),
        h('path', { d: 'M3.4 13.6h9.2' }),
        count > 0
          ? h('circle', {
              cx: 13.8, cy: 2.4, r: 2.2, key: 'badge',
              fill: 'var(--dsw-alias-state-warn-primary)',
              stroke: 'var(--dsw-alias-bg-base)', strokeWidth: 1.1,
            })
          : null,
      ]);
    }

    function ApprovalBanner(props) {
      const { approvals, now, titleOf, onReview, onDismiss, onDecide } = props;
      if (approvals.length === 0) return null;
      return h('div', { className: 'ar-approvals', role: 'region', 'aria-label': t('approval.title') }, [
        h('div', { className: 'ar-meta', key: 'head', role: 'heading', 'aria-level': 3 }, `${t('approval.title')} · ${approvals.length}`),
        approvals.map((row) => {
          const reason = row.runtimeId === 'dsh'
            ? (titleOf(row.sessionId) || row.reason || t('approval.pendingSession'))
            : row.reason;
          return h('div', { className: 'ar-approval', key: row.approvalId }, [
            h('div', { className: 'ar-approvalHead', key: 'head' }, [
              h('span', { className: 'ar-approvalIcon', key: 'icon' }, '⚠'),
              h('div', { className: 'ar-approvalText', key: 'text' }, [
                h('div', { className: 'ar-approvalTitle', key: 'title' }, `${row.runtimeName} · ${row.tool}`),
                h('div', { className: 'ar-approvalReason', key: 'reason', title: reason }, reason),
              ]),
              h('span', { className: 'ar-approvalTime', key: 'time' }, formatRelative(row.since, now)),
            ]),
            h('div', { className: 'ar-approvalActions', key: 'actions' }, (
              row.actionable === true
                ? [
                    h('button', {
                      type: 'button', className: 'ar-btn ar-btn--primary', key: 'allow',
                      onClick: () => onDecide(row, 'allowed-once'),
                    }, t('approval.allowOnce')),
                    h('button', {
                      type: 'button', className: 'ar-btn', key: 'reject',
                      onClick: () => onDecide(row, 'rejected'),
                    }, t('approval.reject')),
                    h('button', {
                      type: 'button', className: 'ar-btn', key: 'open',
                      onClick: () => onReview(row),
                    }, t('approval.openSession')),
                  ]
                : [
                    h('button', {
                      type: 'button', className: 'ar-btn ar-btn--primary', key: 'review',
                      onClick: () => onReview(row),
                    }, t('approval.review')),
                    h('button', {
                      type: 'button', className: 'ar-btn', key: 'dismiss',
                      onClick: () => onDismiss(row),
                    }, t('approval.dismiss')),
                  ]
            )),
          ]);
        }),
      ]);
    }

    const AXON_CSS = `
.ar-axon { display: flex; flex-direction: column; gap: 8px; }
.ar-axonStatus { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
.ar-axonDot { width: 7px; height: 7px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary); flex: none; }
.ar-axonDot--on { background: var(--dsw-alias-state-success-primary); }
.ar-axonConfig { display: flex; flex-direction: column; gap: 6px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); padding: 8px; }
.ar-axonConfigRow { display: flex; gap: 6px; align-items: center; }
.ar-axonConfigRow input { flex: 1 1 auto; min-width: 0; border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; padding: 5px 7px; outline: none; }
.ar-axonConfigRow input:focus { border-color: var(--dsw-alias-brand-primary); }
.ar-axonComposer { display: flex; flex-direction: column; gap: 6px; }
.ar-axonComposer textarea { width: 100%; box-sizing: border-box; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12.5px; padding: 7px 9px; outline: none; resize: vertical; min-height: 54px; }
.ar-axonComposer textarea:focus { border-color: var(--dsw-alias-brand-primary); }
.ar-axonReply { border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); padding: 8px 10px; font-size: 12.5px; line-height: 1.55; white-space: pre-wrap; word-break: break-word; max-height: 240px; overflow: auto; }
.ar-dispatch { border-top: 1px solid var(--dsw-alias-border-l1); margin: 0 12px 10px; padding-top: 10px; display: flex; flex-direction: column; gap: 6px; }
.ar-dispatch textarea { width: 100%; box-sizing: border-box; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12.5px; padding: 7px 9px; outline: none; resize: vertical; min-height: 46px; }
.ar-dispatch textarea:focus { border-color: var(--dsw-alias-brand-primary); }
.ar-axonMeta { color: var(--dsw-alias-label-secondary); font-size: 11px; }
.ar-axonLabel { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
.ar-axonSessions { display: flex; flex-direction: column; gap: 4px; }
.ar-axonSession { display: flex; align-items: center; gap: 6px; font-size: 11.5px; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
`;

    function AxonCard(props) {
      const { runtime, now } = props;
      const extra = runtime.extra !== null && typeof runtime.extra === 'object' ? runtime.extra : {};
      const [config, setConfig] = useState({ teamId: extra.teamId || '', baseUrl: extra.baseUrl || '' });
      const [task, setTask] = useState('');
      const [busy, setBusy] = useState(false);
      const [result, setResult] = useState(null);

      const ready = runtime.installed === true;
      const lastSession = extra.lastSession || '';

      const saveConfig = async () => {
        const response = await storeState.sendAction('axonConfig', 'axon', '', {
          teamId: config.teamId, baseUrl: config.baseUrl,
        });
        if (response && response.ok === true) setResult({ kind: 'info', text: t('axon.configSaved') });
      };

      const send = async (mode, sessionId, approved) => {
        if (busy) return;
        setBusy(true);
        setResult(null);
        try {
          const response = await storeState.sendAction('axonTask', 'axon', '', {
            task, sessionId, mode, approved: approved || null,
          });
          if (response && response.ok === true) {
            setResult({
              kind: response.sessionStatus === 'pending_approval' ? 'approval' : 'reply',
              text: response.reply || '',
              sessionId: response.sessionId,
              runId: response.runId,
              approval: response.approval,
              status: response.sessionStatus,
            });
          } else {
            setResult({ kind: 'error', text: (response && response.error) || t('axon.failed') });
          }
        } catch (error) {
          setResult({ kind: 'error', text: String(error) });
        } finally {
          setBusy(false);
        }
      };

      const cancelRun = async (row) => {
        if (row === null || typeof row.runId !== 'string' || row.runId === '') return;
        setBusy(true);
        try {
          const response = await storeState.sendAction('axonTask', 'axon', '', {
            task: '', sessionId: row.sessionId, mode: 'cancel', runId: row.runId, approved: null,
          });
          if (response && response.ok === true) {
            setResult({ kind: 'note', text: `${t('axon.cancelled')} ${response.sessionStatus || ''}`.trim() });
          } else {
            setResult({ kind: 'error', text: (response && response.error) || t('axon.failed') });
          }
        } finally {
          setBusy(false);
        }
      };

      const decide = async (allow) => {
        if (result === null || typeof result.runId !== 'string' || result.runId === '') return;
        const approved = {};
        for (const id of String(result.approval || '').split(',').map((s) => s.trim()).filter(Boolean)) approved[id] = allow;
        if (Object.keys(approved).length === 0) return;
        setBusy(true);
        try {
          const response = await storeState.sendAction('axonTask', 'axon', '', {
            task: '', sessionId: result.sessionId, mode: 'continue', runId: result.runId, approved,
          });
          if (response && response.ok === true) {
            setResult({
              kind: response.sessionStatus === 'pending_approval' ? 'approval' : 'reply',
              text: response.reply || '',
              sessionId: response.sessionId,
              runId: response.runId,
              approval: response.approval,
              status: response.sessionStatus,
            });
          } else {
            setResult({ kind: 'error', text: (response && response.error) || t('axon.failed') });
          }
        } finally {
          setBusy(false);
        }
      };

      return h('div', { className: 'ar-axon' }, [
        h('style', { dangerouslySetInnerHTML: { __html: AXON_CSS }, key: 'style' }),
        h('div', { className: 'ar-axonStatus', key: 'status' }, [
          h('span', { className: `ar-axonDot ${ready ? 'ar-axonDot--on' : ''}`, key: 'dot' }),
          ready ? t('axon.ready') : t('axon.notReady'),
          extra.credentialName !== '' ? h('span', { className: 'ar-axonMeta', key: 'cred' }, `· ${extra.credentialName}`) : null,
        ]),
        !ready
          ? h('div', { className: 'ar-axonConfig', key: 'config' }, [
              h('div', { className: 'ar-axonMeta', key: 'hint' },
                extra.hasCredential === false ? t('axon.needCredential') : t('axon.needAgentId')),
              h('div', { className: 'ar-axonConfigRow', key: 'team' }, [
                h('input', {
                  id: 'ar-axon-team', key: 'input', value: config.teamId, placeholder: t('axon.teamIdPlaceholder'),
                  'aria-label': t('axon.teamIdPlaceholder'),
                  onChange: (event) => setConfig({ ...config, teamId: event.target.value }),
                }),
              ]),
              h('div', { className: 'ar-axonConfigRow', key: 'base' }, [
                h('input', {
                  id: 'ar-axon-base', key: 'input', value: config.baseUrl, placeholder: t('axon.baseUrlPlaceholder'),
                  'aria-label': t('axon.baseUrlPlaceholder'),
                  onChange: (event) => setConfig({ ...config, baseUrl: event.target.value }),
                }),
              ]),
              h('div', { className: 'ar-crActions', key: 'actions' }, [
                h('button', { type: 'button', className: 'ar-btn ar-btn--primary', key: 'save', onClick: () => { void saveConfig(); } }, t('axon.save')),
              ]),
            ])
          : h('div', { className: 'ar-axonComposer', key: 'composer' }, [
              h('label', { className: 'ar-axonLabel', htmlFor: 'ar-axon-task', key: 'label' }, t('axon.taskLabel')),
              h('textarea', {
                id: 'ar-axon-task', key: 'textarea', rows: 3, value: task,
                placeholder: t('axon.taskPlaceholder'),
                onChange: (event) => setTask(event.target.value),
              }),
              h('div', { className: 'ar-crActions', key: 'actions' }, [
                h('button', {
                  type: 'button', className: 'ar-btn ar-btn--primary', key: 'send', disabled: busy,
                  onClick: () => { void send('new', ''); },
                }, busy ? t('axon.sending') : t('axon.send')),
                lastSession !== ''
                  ? h('button', {
                      type: 'button', className: 'ar-btn', key: 'resume', disabled: busy,
                      onClick: () => { void send('new', lastSession); },
                    }, t('axon.resume'))
                  : null,
              ]),
              result !== null && result.kind === 'reply'
                ? h('div', { className: 'ar-axonReply', key: 'reply', role: 'status', 'aria-live': 'polite' }, result.text)
                : null,
              result !== null && result.kind === 'approval'
                ? h('div', { className: 'ar-axonConfig', key: 'approval' }, [
                    h('div', { className: 'ar-axonMeta', key: 'meta' }, `${t('axon.approval')} ${result.approval || ''}`),
                    h('div', { className: 'ar-crActions', key: 'actions' }, [
                      h('button', { type: 'button', className: 'ar-btn ar-btn--primary', key: 'allow', onClick: () => { void decide(true); } }, t('axon.approve')),
                      h('button', { type: 'button', className: 'ar-btn', key: 'deny', onClick: () => { void decide(false); } }, t('axon.deny')),
                      h('button', { type: 'button', className: 'ar-btn', key: 'cancel', onClick: () => { void cancelRun(result); } }, t('axon.cancel')),
                    ]),
                  ])
                : null,
              result !== null && (result.kind === 'error' || result.kind === 'info' || result.kind === 'note')
                ? h('div', { className: 'ar-axonMeta', key: 'note' }, result.text)
                : null,
              lastSession !== '' ? h('div', { className: 'ar-axonMeta', key: 'session' }, `${t('axon.session')}: ${lastSession}`) : null,
            ]),
        Array.isArray(runtime.sessions) && runtime.sessions.length > 0
          ? h('div', { className: 'ar-axonSessions', key: 'sessions' }, runtime.sessions.slice(0, 5).map((session) => h('div', { className: 'ar-axonSession', key: session.sessionId }, session.title)))
          : null,
      ]);
    }

    function RuntimeCard(props) {
      const { runtime, now, expanded, sessionTitle, onToggle, onOpen, onInterrupt } = props;
      const [composerOpen, setComposerOpen] = useState(false);
      const [task, setTask] = useState('');
      const [busy, setBusy] = useState(false);
      const status = runtimeStatusKey(runtime.status);
      const sessions = Array.isArray(runtime.sessions) ? runtime.sessions : [];
      const approvals = Array.isArray(runtime.approvals) ? runtime.approvals : [];
      const active = runtime.active !== null && typeof runtime.active === 'object' ? runtime.active : null;
      const notInstalled = runtime.installed !== true;
      const mode = runtime.extra !== null && typeof runtime.extra === 'object' && typeof runtime.extra.mode === 'string' ? runtime.extra.mode : '';

      const meta = [];
      if (active !== null) {
        if (active.model !== '') meta.push(active.model);
        const tokens = formatTokens(active.tokens);
        if (tokens !== '') meta.push(`${t('tokens')} ${tokens}`);
        if (active.cwd !== '') meta.push(active.cwd);
        const when = formatRelative(active.lastActivityAt || active.updatedAt, now);
        if (when !== '') meta.push(when);
      }
      const creditUse = creditUseOf(runtime);
      if (creditUse !== null) {
        const creditToday = formatCredits(creditUse.today);
        const creditWeek = formatCredits(creditUse.week);
        if (creditToday !== '') meta.push(t('credits.today', { n: creditToday }));
        if (creditWeek !== '') meta.push(t('credits.week', { n: creditWeek }));
      }
      for (const entry of usageOf(runtime).slice(0, 2)) {
        meta.push(`${entry.provider} ${entry.feature} ${entry.used}`);
      }

      const dispatchable = runtime.id !== 'dsh' && runtime.id !== 'axon' && runtime.installed === true;

      const sendTask = async () => {
        if (busy || task.trim() === '') return;
        setBusy(true);
        try {
          const response = await storeState.sendAction('dispatchTask', runtime.id, '', { task });
          setComposerOpen(false);
          setTask('');
          storeState.showMessage(response && response.ok === true
            ? t('dispatch.sent', { name: runtime.name })
            : t('dispatch.failed', { name: runtime.name }));
        } finally {
          setBusy(false);
        }
      };

      const rows = expanded
        ? sessions.slice(0, 8).map((session) => {
          const title = shortTitle(sessionTitle(session.sessionId), session.title);
          const when = formatRelative(session.lastActivityAt || session.updatedAt, now);
          return h('div', {
            className: 'ar-session', key: session.sessionId, title,
            onClick: () => onOpen(runtime, session),
          }, [
            h(StatusDot, { status: sessionStatusKey(session.status), key: 'dot' }),
            h('span', { className: 'ar-sessionTitle', key: 'title' }, title),
            when !== '' ? h('span', { className: 'ar-sessionMeta', key: 'meta' }, when) : null,
            runtime.id === 'dsh'
              ? h('button', {
                type: 'button', className: 'ar-linkBtn', key: 'stop',
                title: t('runtime.interrupt'),
                onClick: (event) => { event.stopPropagation(); onInterrupt(runtime, session); },
              }, '■')
              : null,
          ]);
        })
        : [];

      return h('div', { className: `ar-card ar-card--${status}` }, [
        h('div', { className: 'ar-cardHead', key: 'head' }, [
          h(RuntimeBadge, { runtimeId: runtime.id, key: 'badge' }),
          h('span', { className: 'ar-cardName', key: 'name' }, runtime.name),
          approvals.length > 0 ? h('span', { className: 'ar-count', key: 'count' }, String(approvals.length)) : null,
          h(Pill, { status, key: 'pill' }),
        ]),
        h('div', { className: 'ar-cardBody', key: 'body' }, [
          h('div', { className: 'ar-cardTitle', key: 'title' },
            notInstalled
              ? t('runtime.notInstalled')
              : (active !== null
                ? shortTitle(sessionTitle(active.sessionId), active.title)
                : (mode !== '' ? `${mode} · ${t('runtime.noActive')}` : t('runtime.noActive')))),
          meta.length > 0
            ? h('div', { className: 'ar-cardMeta', key: 'meta' }, meta.map((item, index) => h('span', { key: index }, item)))
            : null,
          active !== null && active.progress !== null && typeof active.progress === 'object'
            ? h('div', { className: 'ar-cardMeta', key: 'progress' }, [
              h('span', { key: 'label' }, t('runtime.progress', { done: active.progress.done, total: active.progress.total })),
            ])
            : null,
        ]),
        dispatchable && composerOpen
          ? h('div', { className: 'ar-dispatch', key: 'dispatch' }, [
              h('label', { className: 'ar-axonLabel', htmlFor: `ar-dispatch-${runtime.id}`, key: 'label' }, t('dispatch.label', { name: runtime.name })),
              h('textarea', {
                id: `ar-dispatch-${runtime.id}`, key: 'textarea', rows: 2, value: task,
                placeholder: t('dispatch.placeholder'),
                onChange: (event) => setTask(event.target.value),
              }),
              h('div', { className: 'ar-crActions', key: 'actions' }, [
                h('button', { type: 'button', className: 'ar-btn', key: 'cancel', onClick: () => setComposerOpen(false) }, t('dispatch.cancel')),
                h('button', {
                  type: 'button', className: 'ar-btn ar-btn--primary', key: 'send', disabled: busy,
                  onClick: () => { void sendTask(); },
                }, busy ? t('dispatch.sending') : t('dispatch.send')),
              ]),
            ])
          : null,
        notInstalled
          ? null
          : h('div', { className: 'ar-cardFoot', key: 'foot' }, [
            sessions.length > 0
              ? h('button', {
                type: 'button', className: 'ar-linkBtn', key: 'toggle',
                onClick: () => onToggle(runtime.id),
              }, [
                h('span', { className: `ar-chevron${expanded ? ' ar-chevron--open' : ''}`, key: 'chevron' }, '›'),
                h('span', { key: 'label' }, t('runtime.sessions', { count: sessions.length })),
              ])
              : null,
            dispatchable
              ? h('button', {
                type: 'button', className: 'ar-linkBtn', key: 'dispatch',
                'aria-expanded': composerOpen === true,
                onClick: () => setComposerOpen(!composerOpen),
              }, t('dispatch.action'))
              : null,
            h('span', { className: 'ar-spacer', key: 'spacer' }),
            active !== null && active.sessionId
              ? h('button', {
                type: 'button', className: 'ar-linkBtn', key: 'open',
                onClick: () => onOpen(runtime, null),
              }, t('runtime.open'))
              : null,
            runtime.id === 'dsh' && active !== null && active.sessionId
              ? h('button', {
                type: 'button', className: 'ar-linkBtn', key: 'stop',
                onClick: () => onInterrupt(runtime, { sessionId: active.sessionId }),
              }, t('runtime.interrupt'))
              : null,
          ]),
        rows.length > 0 ? h('div', { className: 'ar-sessions', key: 'sessions' }, rows) : null,
      ]);
    }

    function ActivityFeed(props) {
      const { events, now } = props;
      const list = (Array.isArray(events) ? events : []).slice(0, 8);
      return h('div', { className: 'ar-activity' }, [
        h('div', { className: 'ar-sectionTitle', key: 'title', role: 'heading', 'aria-level': 3 }, [
          t('activity.title'),
          list.length > 0 ? h('span', { className: 'ar-meta', key: 'count' }, String(list.length)) : null,
        ]),
        list.length === 0
          ? h('div', { className: 'ar-meta', key: 'empty' }, t('activity.empty'))
          : h('div', { className: 'ar-activityList', key: 'list' }, list.map((event) => {
              const text = event.kind === 'status'
                ? `${event.runtimeName} ${t(`status.${runtimeStatusKey(event.from)}`)} → ${t(`status.${runtimeStatusKey(event.to)}`)}`
                : event.kind === 'session'
                  ? `${event.runtimeName} · ${t('activity.newSession')} ${event.title}`
                  : event.kind === 'session-status'
                    ? `${event.title} ${t(`status.${runtimeStatusKey(event.from)}`)} → ${t(`status.${runtimeStatusKey(event.to)}`)}`
                    : `${event.runtimeName} · ${t('approval.title')} ${event.reason}`;
              return h('div', { className: 'ar-activityRow', key: event.id, title: text }, [
                h('span', { className: `ar-dot ar-dot--${event.kind === 'approval' ? 'waiting' : 'idle'}`, key: 'dot' }),
                h('span', { className: 'ar-activityText', key: 'text' }, text),
                h('span', { className: 'ar-activityTime', key: 'time' }, formatRelative(event.at, now)),
              ]);
            })),
      ]);
    }

    const noopUseSessions = () => null;

    function headerTextOf(item) {
      const headers = item.headers !== null && typeof item.headers === 'object' ? item.headers : {};
      return Object.keys(headers).length === 0 ? '' : JSON.stringify(headers, null, 2);
    }

    function parseHeaderText(text) {
      const trimmed = String(text === undefined || text === null ? '' : text).trim();
      if (trimmed === '') return {};
      try {
        const parsed = JSON.parse(trimmed);
        return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
      } catch {
        return {};
      }
    }

    const RUNTIME_OPTIONS = [
      { id: 'workbuddy', name: 'WorkBuddy' },
      { id: 'codebuddy', name: 'CodeBuddy CN' },
      { id: 'codex', name: 'Codex++' },
      { id: 'cursor', name: 'Cursor' },
      { id: 'dsh', name: 'DeepSeek Harness' },
    ];

    /**
     * Ready-made calls for the services this console knows about. Clicking one
     * opens the invoke form pre-filled, so the placeholders can still be edited
     * before the request goes out.
     */
    const PRESET_CALLS = {
      axon: [
        {
          id: 'invoke', labelKey: 'preset.invoke', method: 'POST',
          url: 'https://api.aiops.anchnet.com/invoke/sse',
          body: [
            '{',
            '  "team_id": "491f51bf-6b34-4c89-ba52-bc89054ca0c5",',
            '  "type": "agent",',
            '  "task": "Summarize why agent-to-agent payments matter",',
            '  "session_id": null',
            '}',
          ].join('\n'),
        },
        { id: 'directory', labelKey: 'preset.directory', method: 'GET', url: 'https://axon-agents.com/api/agents', body: '' },
        { id: 'register', labelKey: 'preset.register', method: 'POST', url: 'https://axon-agents.com/api/agents', body: [
          '{',
          '  "agentId": "my-agent",',
          '  "name": "My Agent",',
          '  "capabilities": ["research", "summarization"],',
          '  "publicKey": "YOUR_AGENT_PUBLIC_KEY",',
          '  "walletAddress": "YOUR_WALLET_ADDRESS"',
          '}',
        ].join('\n') },
        { id: 'result', labelKey: 'preset.result', method: 'GET', url: 'https://axon-agents.com/api/tasks/TASK_ID', body: '' },
      ],
    };

    function runtimeNameOf(id) {
      const found = RUNTIME_OPTIONS.find((option) => option.id === id);
      return found !== undefined ? found.name : id;
    }

    const CREDENTIALS_CSS = `
.ar-cr { display: flex; flex-direction: column; gap: 12px; padding: 4px 0; min-width: 0; }
.ar-crHead { display: flex; align-items: flex-start; gap: 12px; }
.ar-crHead > div { flex: 1 1 auto; min-width: 0; }
.ar-crTitle { font-size: 15px; font-weight: 650; }
.ar-crHint { color: var(--dsw-alias-label-secondary); font-size: 12px; margin-top: 2px; line-height: 1.5; }
.ar-crNotice { border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); border-radius: 8px; padding: 8px 10px; font-size: 12px; }
.ar-crForm { border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); border-radius: 10px; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
.ar-crField { display: flex; flex-direction: column; gap: 4px; font-size: 12px; }
.ar-crField span { color: var(--dsw-alias-label-secondary); }
.ar-crField input, .ar-crField select { width: 100%; box-sizing: border-box; border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; padding: 6px 8px; outline: none; }
.ar-crField input:focus, .ar-crField select:focus { border-color: var(--dsw-alias-brand-primary); }
.ar-crActions { display: flex; justify-content: flex-end; gap: 8px; }
.ar-crEmpty { color: var(--dsw-alias-label-secondary); font-size: 12px; padding: 14px 0; }
.ar-crList { display: flex; flex-direction: column; gap: 8px; }
.ar-crRow { display: flex; align-items: center; gap: 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); padding: 10px 12px; min-width: 0; }
.ar-crRowMain { flex: 1 1 auto; min-width: 0; }
.ar-crName { font-weight: 600; font-size: 13px; }
.ar-crMeta { color: var(--dsw-alias-label-secondary); font-size: 11.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ar-crRowMeta { color: var(--dsw-alias-label-secondary); font-size: 11.5px; flex: none; }
.ar-crInlineInput { margin-top: 6px; width: 100%; box-sizing: border-box; border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; padding: 5px 8px; outline: none; }
.ar-crInlineInput:focus { border-color: var(--dsw-alias-brand-primary); }
.ar-crItem { display: flex; flex-direction: column; gap: 8px; }
.ar-crField textarea { width: 100%; box-sizing: border-box; border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12.5px; padding: 6px 8px; outline: none; resize: vertical; }
.ar-crField textarea:focus { border-color: var(--dsw-alias-brand-primary); }
.ar-crCheck { display: flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--dsw-alias-label-secondary); }
.ar-crCheck input { accent-color: var(--dsw-alias-brand-primary); }
.ar-crResult { margin: 0; max-height: 220px; overflow: auto; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-family: var(--dsw-alias-font-mono); font-size: 11.5px; line-height: 1.5; padding: 8px 10px; white-space: pre-wrap; word-break: break-word; }
`;

    function AgentNamesSection() {
      const [state, setState] = useState({ loading: true, runtimes: [], names: {}, notice: '' });
      const [drafts, setDrafts] = useState({});

      const reload = async () => {
        try {
          const response = await fetch(`${API}/snapshot`, { cache: 'no-store' });
          const data = await response.json();
          setState({
            loading: false,
            runtimes: Array.isArray(data.runtimes) ? data.runtimes : [],
            names: data.names !== null && typeof data.names === 'object' ? data.names : {},
            notice: '',
          });
        } catch (error) {
          setState({ loading: false, runtimes: [], names: {}, notice: String(error) });
        }
      };

      useEffect(() => { void reload(); }, []);

      const save = async (runtimeId) => {
        const value = drafts[runtimeId] !== undefined ? drafts[runtimeId] : (state.names[runtimeId] || '');
        try {
          const response = await fetch(`${API}/action`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ action: 'setName', runtimeId, name: value }),
          });
          const result = await response.json();
          if (result.ok !== true) {
            setState({ ...state, notice: t('names.failed') });
            return;
          }
          setDrafts({ ...drafts, [runtimeId]: undefined });
          setState({ ...state, notice: t('names.saved') });
          await reload();
        } catch (error) {
          setState({ ...state, notice: String(error) });
        }
      };

      return h('div', { className: 'ar-cr' }, [
        h('style', { dangerouslySetInnerHTML: { __html: CREDENTIALS_CSS }, key: 'style' }),
        h('div', { className: 'ar-crHead', key: 'head' }, [
          h('div', { key: 'text' }, [
            h('div', { className: 'ar-crTitle', key: 'title' }, t('names.title')),
            h('div', { className: 'ar-crHint', key: 'hint' }, t('names.hint')),
          ]),
        ]),
        state.notice !== '' ? h('div', { className: 'ar-crNotice', key: 'notice' }, state.notice) : null,
        state.loading
          ? h('div', { className: 'ar-crEmpty', key: 'loading' }, t('credentials.loading'))
          : h('div', { className: 'ar-crList', key: 'list' }, state.runtimes.map((runtime) => {
            const alias = state.names[runtime.id] || '';
            const value = drafts[runtime.id] !== undefined ? drafts[runtime.id] : alias;
            return h('div', { className: 'ar-crRow', key: runtime.id }, [
              h('div', { className: 'ar-crRowMain', key: 'main' }, [
                h('div', { className: 'ar-crName', key: 'name' }, runtime.name),
                h('div', { className: 'ar-crMeta', key: 'meta' },
                  alias !== '' ? t('names.aliased', { builtin: runtime.builtinName || runtime.id }) : (runtime.builtinName || runtime.id)),
                h('input', {
                  key: 'input',
                  className: 'ar-crInlineInput',
                  value: value === undefined ? '' : value,
                  placeholder: runtime.builtinName || runtime.id,
                  onChange: (event) => setDrafts({ ...drafts, [runtime.id]: event.target.value }),
                }),
              ]),
              h('button', {
                type: 'button', className: 'ar-btn ar-btn--primary', key: 'save',
                onClick: () => { void save(runtime.id); },
              }, t('names.save')),
            ]);
          })),
      ]);
    }

    function CredentialsSection() {
      const [state, setState] = useState({ loading: true, items: [], error: '', notice: '' });
      const [draft, setDraft] = useState(null);
      const [invoke, setInvoke] = useState(null);

      const reload = async () => {
        try {
          const response = await fetch(`${API}/credentials`, { cache: 'no-store' });
          const data = await response.json();
          setState({
            loading: false,
            items: Array.isArray(data.items) ? data.items : [],
            error: data.ok === true ? '' : (typeof data.error === 'string' ? data.error : ''),
            notice: '',
          });
        } catch (error) {
          setState({ loading: false, items: [], error: String(error), notice: '' });
        }
      };

      useEffect(() => { void reload(); }, []);

      const submit = async () => {
        if (draft === null) return;
        if (draft.name.trim() === '' || draft.secret.trim() === '') {
          setState({ ...state, notice: t('credentials.required') });
          return;
        }
        try {
          const response = await fetch(`${API}/credentials`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              name: draft.name, agent: draft.agent, purpose: draft.purpose, secret: draft.secret,
              headers: parseHeaderText(draft.headers),
            }),
          });
          const result = await response.json();
          if (result.ok !== true) {
            setState({ ...state, notice: t('credentials.failed') });
            return;
          }
          setDraft(null);
          setState({ ...state, notice: '' });
          await reload();
        } catch (error) {
          setState({ ...state, notice: String(error) });
        }
      };

      const remove = async (id) => {
        try {
          await fetch(`${API}/credentials`, {
            method: 'DELETE',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ id }),
          });
        } catch {
          // The list refresh reports whatever remains.
        }
        await reload();
      };

      const sendInvoke = async () => {
        if (invoke === null) return;
        if (invoke.url.trim() === '') {
          setInvoke({ ...invoke, result: t('credentials.urlRequired') });
          return;
        }
        setInvoke({ ...invoke, result: t('credentials.sending') });
        try {
          const response = await fetch(`${API}/action`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              action: 'invoke', id: invoke.id, url: invoke.url, method: invoke.method, body: invoke.body,
              headers: parseHeaderText(invoke.headers), timeoutMs: invoke.timeoutMs,
              limit: invoke.fullOutput === true ? 200000 : invoke.limit,
            }),
          });
          const result = await response.json();
          if (result.ok !== true) {
            setInvoke({ ...invoke, result: `${t('credentials.callFailed')}\n${result.error || ''}` });
            return;
          }
          setInvoke({ ...invoke, result: `HTTP ${result.status}\n\n${result.body}` });
        } catch (error) {
          setInvoke({ ...invoke, result: String(error) });
        }
      };

      const field = (key, labelKey, placeholderKey, value, onChange, type) => h('label', { className: 'ar-crField', key }, [
        h('span', { key: 'label' }, t(labelKey)),
        h('input', {
          key: 'input',
          type: type || 'text',
          value,
          placeholder: t(placeholderKey),
          onChange: (event) => onChange(event.target.value),
        }),
      ]);

      return h('div', { className: 'ar-cr' }, [
        h('style', { dangerouslySetInnerHTML: { __html: CREDENTIALS_CSS }, key: 'style' }),
        h('div', { className: 'ar-crHead', key: 'head' }, [
          h('div', { key: 'text' }, [
            h('div', { className: 'ar-crTitle', key: 'title' }, t('credentials.title')),
            h('div', { className: 'ar-crHint', key: 'hint' }, t('credentials.hint')),
          ]),
          h('button', {
            type: 'button', className: 'ar-btn ar-btn--primary', key: 'add',
            onClick: () => setDraft({ name: '', agent: 'workbuddy', purpose: '', secret: '', headers: '' }),
          }, t('credentials.add')),
        ]),
        state.notice !== '' ? h('div', { className: 'ar-crNotice', key: 'notice' }, state.notice) : null,
        state.error !== '' ? h('div', { className: 'ar-crNotice', key: 'error' }, state.error) : null,
        draft !== null ? h('div', { className: 'ar-crForm', key: 'form' }, [
          field('name', 'credentials.name', 'credentials.namePlaceholder', draft.name, (value) => setDraft({ ...draft, name: value })),
          h('label', { className: 'ar-crField', key: 'agent' }, [
            h('span', { key: 'label' }, t('credentials.agent')),
            h('input', {
              key: 'input',
              list: 'agent-runtimes-agent-options',
              value: draft.agent,
              placeholder: t('credentials.agentPlaceholder'),
              onChange: (event) => setDraft({ ...draft, agent: event.target.value }),
            }),
            h('datalist', { id: 'agent-runtimes-agent-options', key: 'datalist' },
              RUNTIME_OPTIONS.map((option) => h('option', { value: option.id, key: option.id }, option.name))),
          ]),
          field('purpose', 'credentials.purpose', 'credentials.purposePlaceholder', draft.purpose, (value) => setDraft({ ...draft, purpose: value })),
          field('secret', 'credentials.secret', 'credentials.secretPlaceholder', draft.secret, (value) => setDraft({ ...draft, secret: value }), 'password'),
          h('label', { className: 'ar-crField', key: 'headers' }, [
            h('span', { key: 'label' }, t('credentials.headers')),
            h('textarea', {
              key: 'textarea', rows: 3,
              value: draft.headers,
              placeholder: '{"x-signature-key-id": "{{axon-sig-id}}"}',
              onChange: (event) => setDraft({ ...draft, headers: event.target.value }),
            }),
          ]),
          h('div', { className: 'ar-crActions', key: 'actions' }, [
            h('button', { type: 'button', className: 'ar-btn', key: 'cancel', onClick: () => setDraft(null) }, t('credentials.cancel')),
            h('button', { type: 'button', className: 'ar-btn ar-btn--primary', key: 'confirm', onClick: () => { void submit(); } }, t('credentials.confirm')),
          ]),
        ]) : null,
        state.loading
          ? h('div', { className: 'ar-crEmpty', key: 'loading' }, t('credentials.loading'))
          : state.items.length === 0
            ? h('div', { className: 'ar-crEmpty', key: 'empty' }, t('credentials.empty'))
            : h('div', { className: 'ar-crList', key: 'list' }, state.items.map((item) => h('div', { className: 'ar-crItem', key: item.id }, [
              h('div', { className: 'ar-crRow', key: 'row' }, [
                h('div', { className: 'ar-crRowMain', key: 'main' }, [
                  h('div', { className: 'ar-crName', key: 'name' }, item.name),
                  h('div', { className: 'ar-crMeta', key: 'meta' },
                    `${runtimeNameOf(item.agent)} · ${item.ref} · ${item.configured ? t('credentials.configured') : t('credentials.missing')}`),
                  item.purpose !== '' ? h('div', { className: 'ar-crMeta', key: 'purpose' }, item.purpose) : null,
                ]),
                h('div', { className: 'ar-crRowMeta', key: 'time' }, formatRelative(item.createdAt, Date.now())),
                (PRESET_CALLS[item.agent] || []).map((preset) => h('button', {
                  type: 'button', className: 'ar-linkBtn', key: preset.id,
                  onClick: () => setInvoke({ id: item.id, url: preset.url, method: preset.method, body: preset.body, headers: headerTextOf(item), timeoutMs: 60000, limit: 50000, result: null }),
                }, t(preset.labelKey))),
                h('button', {
                  type: 'button', className: 'ar-linkBtn', key: 'invoke',
                  onClick: () => setInvoke({ id: item.id, url: '', method: 'POST', body: '', headers: headerTextOf(item), timeoutMs: 60000, limit: 50000, result: null }),
                }, t('credentials.invoke')),
                h('button', { type: 'button', className: 'ar-linkBtn', key: 'delete', onClick: () => { void remove(item.id); } }, t('credentials.remove')),
              ]),
              invoke !== null && invoke.id === item.id ? h('div', { className: 'ar-crForm', key: 'invokeForm' }, [
                h('label', { className: 'ar-crField', key: 'url' }, [
                  h('span', { key: 'label' }, t('credentials.url')),
                  h('input', {
                    key: 'input', value: invoke.url, placeholder: 'https://…',
                    onChange: (event) => setInvoke({ ...invoke, url: event.target.value }),
                  }),
                ]),
                h('label', { className: 'ar-crField', key: 'method' }, [
                  h('span', { key: 'label' }, t('credentials.method')),
                  h('select', {
                    key: 'select', value: invoke.method,
                    onChange: (event) => setInvoke({ ...invoke, method: event.target.value }),
                  }, ['GET', 'POST', 'PUT', 'DELETE'].map((verb) => h('option', { value: verb, key: verb }, verb))),
                ]),
                h('label', { className: 'ar-crField', key: 'body' }, [
                  h('span', { key: 'label' }, t('credentials.body')),
                  h('textarea', {
                    key: 'textarea', rows: 4, value: invoke.body, placeholder: '{"…": "…"}',
                    onChange: (event) => setInvoke({ ...invoke, body: event.target.value }),
                  }),
                ]),
                h('label', { className: 'ar-crField', key: 'headers' }, [
                  h('span', { key: 'label' }, t('credentials.headers')),
                  h('textarea', {
                    key: 'textarea', rows: 3, value: invoke.headers,
                    placeholder: '{"x-signature-key-id": "{{axon-sig-id}}"}',
                    onChange: (event) => setInvoke({ ...invoke, headers: event.target.value }),
                  }),
                ]),
                h('label', { className: 'ar-crCheck', key: 'fullOutput' }, [
                  h('input', {
                    type: 'checkbox', checked: invoke.fullOutput === true,
                    onChange: (event) => setInvoke({ ...invoke, fullOutput: event.target.checked }),
                  }),
                  h('span', { key: 'label' }, t('credentials.fullOutput')),
                ]),
                h('div', { className: 'ar-crActions', key: 'actions' }, [
                  h('button', { type: 'button', className: 'ar-btn', key: 'close', onClick: () => setInvoke(null) }, t('credentials.cancel')),
                  h('button', { type: 'button', className: 'ar-btn ar-btn--primary', key: 'send', onClick: () => { void sendInvoke(); } }, t('credentials.send')),
                ]),
                invoke.result !== null ? h('pre', { className: 'ar-crResult', key: 'result' }, invoke.result) : null,
              ]) : null,
            ]))),
      ]);
    }

    function HiveHex(props) {
      const { runtime, selected, onSelect, mode } = props;
      const usageMode = mode === 'usage';
      const status = runtime.installed === true ? runtimeStatusKey(runtime.status) : 'absent';
      const sessions = Array.isArray(runtime.sessions) ? runtime.sessions : [];
      const approvals = Array.isArray(runtime.approvals) ? runtime.approvals : [];
      const group = usageMode && runtime.installed === true ? usageGroupsOf(runtime)[0] : undefined;
      const sessionMeta = t('runtime.sessions', { count: sessions.length });
      const approvalMeta = approvals.length > 0 ? t('header.pending', { count: approvals.length }) : '';
      const label = [runtime.name, ...(
        usageMode ? (group ? [...new Set([group.cellLabel, group.label]), group.compact] : [t('usage.noData')])
          : [t(`status.${status}`), sessionMeta, approvalMeta]
      )].filter(Boolean).join(', ');
      return h('button', {
        type: 'button',
        className: `ar-hexBtn${selected ? ' ar-hexBtn--on' : ''}`,
        onClick: () => { onSelect(runtime.id); },
        'aria-pressed': selected === true,
        'aria-label': label,
        title: label,
      }, h('span', { className: `ar-hexFrame${usageMode ? '' : ` ar-hexFrame--${status}`}` }, h('span', { className: 'ar-hex' }, [
        h('span', { className: 'ar-hexName', key: 'name' }, runtime.name),
        ...(usageMode
          ? [
              h('span', { className: 'ar-hexMeta', key: 'unit' }, group ? group.cellLabel : t('usage.noData')),
              group ? h('span', { className: 'ar-hexMeta', key: 'reading' }, group.compact) : null,
            ]
          : [
              h(Pill, { status, key: 'pill' }),
              h('span', { className: 'ar-hexMeta', key: 'sessions' }, sessionMeta),
              approvalMeta ? h('span', { className: 'ar-hexMeta ar-hexWarn', key: 'approvals' }, approvalMeta) : null,
            ]),
      ])));
    }

    function Hive(props) {
      const { runtimes, selectedId, onSelect, mode } = props;
      // Four cells per row keep the comb compact for the mainstream runtimes
      // plus absent ones; extra rows tessellate on their own.
      const stride = 4;
      const rows = [];
      for (let index = 0; index < runtimes.length; index += stride) {
        rows.push(runtimes.slice(index, index + stride));
      }
      return h('div', { className: 'ar-hive', key: 'hive' },
        rows.map((row, rowIndex) => h('div', { className: 'ar-hiveRow', key: `row-${rowIndex}` },
          row.map((runtime) => h(HiveHex, {
            key: runtime.id, runtime, mode,
            selected: selectedId === runtime.id,
            onSelect: (id) => { onSelect(id); },
          })))));
    }

    /* The composer may target any dispatch channel the host implements; the
     * blind trio goes through UI scripting and never reports back. */
    const DECK_TARGETS = ['dsh', 'axon', 'workbuddy', 'codebuddy', 'cursor'];
    const DECK_BLIND = ['workbuddy', 'codebuddy', 'cursor'];
    const CHAIN_TARGETS = ['dsh', 'axon'];

    function taskIsActive(task) {
      return task.status === 'pending' || task.status === 'running' || task.status === 'waiting';
    }

    function taskCanDecide(task) {
      return task.runtimeId === 'axon' && task.status === 'waiting' && task.canDecide === true
        && typeof task.decisionNonce === 'string' && task.decisionNonce !== '';
    }

    function waitingTaskCount(tasks) {
      return Array.isArray(tasks) ? tasks.filter(taskCanDecide).length : 0;
    }

    function DeckFold({ title, count, children }) {
      return h('details', { className: 'ar-deckFold' }, [
        h('summary', { key: 'summary' }, [
          title,
          h('span', { className: 'ar-deckCount', key: 'count' }, `(${count})`),
        ]),
        h('div', { className: 'ar-deckSection', key: 'content' }, children),
      ]);
    }

    function TaskResult({ result }) {
      // Don't put large results in the collapsed row or its accessible name.
      const [open, setOpen] = useState(false);
      const trimmed = result.trim();
      const preview = trimmed.slice(0, 160).replace(/\s+/g, ' ');
      return h('details', { className: 'ar-taskDetails', onToggle: (event) => setOpen(event.currentTarget.open) }, [
        h('summary', { key: 'summary' }, [
          t('deck.result'),
          h('span', { className: 'ar-taskPreview', 'aria-hidden': true, key: 'preview' },
            `${preview}${trimmed.length > 160 ? '…' : ''}`),
        ]),
        open ? h('div', { className: 'ar-taskResult', key: 'result', role: 'region', 'aria-label': t('deck.result'), tabIndex: 0 }, result) : null,
      ]);
    }

    function TaskDecision({ task, name, store }) {
      const [busy, setBusy] = useState(false);
      const submit = async (allow) => {
        if (busy) return;
        setBusy(true);
        const reply = await store.sendAction('task.axonDecision', 'axon', '', {
          taskId: task.id, decisionNonce: task.decisionNonce, allow,
        });
        if (reply && reply.ok === true) {
          store.showMessage(t('action.decisionSent', { name }));
        } else {
          setBusy(false);
          store.showMessage(reply && reply.error
            ? t('deck.runFailed', { error: reply.error }) : t('action.decisionFailed', { name }));
        }
        void store.refresh();
      };
      return h('div', { className: 'ar-deckBar', 'aria-busy': busy }, [
        h('button', { type: 'button', className: 'ar-btn ar-btn--primary', disabled: busy, key: 'allow', onClick: () => { void submit(true); } }, t('approval.allowOnce')),
        h('button', { type: 'button', className: 'ar-btn', disabled: busy, key: 'reject', onClick: () => { void submit(false); } }, t('approval.reject')),
      ]);
    }

    function TaskRows({ tasks, now, chainOf, nameOf, onOpen, store }) {
      // A chain step that has been running for over 10 minutes is likely
      // wedged; highlight it so a stuck run stands out in the deck.
      const STALL_MS = 10 * 60 * 1000;
      return h('ul', { className: 'ar-taskList', role: 'list' }, tasks.map((task) => {
        const chain = task.chainId ? chainOf(task.chainId) : undefined;
        const chainName = task.chainName || (chain && chain.name);
        const stepCount = task.stepCount || (chain && chain.steps.length);
        const step = chainName && stepCount > 0 && task.stepIndex >= 0
          ? `${chainName} · ${t('task.step', { n: task.stepIndex + 1, total: stepCount })}`
          : chainName;
        const statusLabel = t(`task.${task.status}`);
        const name = nameOf(task.runtimeId);
        const stalled = task.status === 'running' && typeof task.startedAt === 'number' && now - task.startedAt > STALL_MS;
        // A chain's active step renders a mini progress bar so the whole
        // chain is visible at a glance; earlier steps stay done, the current
        // one pulses, and a wedged step turns amber.
        const chainProgress = chainName && stepCount > 0 && task.stepIndex >= 0
          ? h('div', { className: 'ar-chainProgress', role: 'progressbar',
              'aria-label': step, 'aria-valuenow': task.stepIndex + 1, 'aria-valuemin': 1, 'aria-valuemax': stepCount, key: 'chainProgress' },
            Array.from({ length: stepCount }, (_, at) => {
              const cls = at < task.stepIndex ? 'ar-chainStep ar-chainStep--done'
                : at === task.stepIndex ? `ar-chainStep ar-chainStep--current${stalled ? ' ar-chainStep--stalled' : ''}`
                  : 'ar-chainStep';
              return h('span', { className: cls, key: at });
            }))
          : null;
        return h('li', { className: `ar-taskRow${stalled ? ' ar-taskRow--stalled' : ''}`, key: task.id }, [
          h('span', { 'aria-hidden': true, key: 'badge' }, h(RuntimeBadge, { runtimeId: task.runtimeId })),
          h('div', { className: 'ar-taskMain', key: 'main' }, [
            h('div', { className: 'ar-taskHead', key: 'head' }, [
              h('span', { className: 'ar-crName', key: 'runtime' }, name),
              h('span', { className: `ar-taskStatus ar-taskStatus--${task.status}`, key: 'status' }, statusLabel),
              step ? h('span', { className: 'ar-taskChain', key: 'step' }, step) : null,
              h('span', { className: 'ar-taskTime', key: 'time' }, formatRelative(task.createdAt, now)),
            ]),
            h('div', { className: 'ar-taskPrompt', key: 'prompt', title: task.prompt }, task.prompt),
            chainProgress !== null
              ? chainProgress
              : (task.status === 'running' ? h('progress', { className: 'ar-taskProgress', 'aria-label': `${name}: ${statusLabel}`, key: 'progress' }) : null),
            taskCanDecide(task)
              ? h(TaskDecision, { task, name, store, key: `decision:${task.decisionNonce}` }) : null,
            typeof task.error === 'string' && task.error !== ''
              ? h('div', { className: 'ar-taskError', key: 'error' }, task.error) : null,
            typeof task.result === 'string' && task.result !== ''
              ? h(TaskResult, { result: task.result, key: 'result' }) : null,
            task.runtimeId === 'dsh' && task.sessionId
              ? h('div', { className: 'ar-deckBar', key: 'actions' }, h('button', {
                type: 'button', className: 'ar-btn',
                onClick: () => onOpen({ id: 'dsh', name }, { sessionId: task.sessionId }),
              }, t('deck.openSession'))) : null,
          ]),
        ]);
      }));
    }

    /** Finished tasks grouped by chain run; a multi-step chain run reads as
     *  one group with a step summary, lone tasks stay individual rows. */
    function ChainHistory({ tasks, now, chainOf, nameOf, onOpen, store }) {
      const groups = [];
      const singles = [];
      for (const task of tasks) {
        const runId = task.chainRunId;
        if (runId && task.chainName) {
          let group = groups.find((row) => row.runId === runId);
          if (group === undefined) {
            group = { runId, chainName: task.chainName, chainId: task.chainId, steps: [] };
            groups.push(group);
          }
          group.steps.push(task);
        } else {
          singles.push(task);
        }
      }
      return h('div', { key: 'wrap' }, [
        ...groups.map((group) => {
          const done = group.steps.filter((step) => step.status === 'done').length;
          const failed = group.steps.find((step) => step.status === 'failed' || step.status === 'waiting');
          const chain = group.chainId ? chainOf(group.chainId) : undefined;
          const total = group.steps[0]?.stepCount || (chain && chain.steps.length) || group.steps.length;
          const label = failed
            ? t('deck.chainRunStatus', { name: group.chainName, done, total })
            : t('deck.chainRunDone', { name: group.chainName, done, total });
          return h('div', { className: 'ar-chainRun', key: group.runId }, [
            h('div', { className: 'ar-deckBar', key: 'head' }, [
              h('span', { className: 'ar-crName', key: 'n' }, label),
              h('span', { className: 'ar-crMeta', key: 'm' }, failed ? t(`task.${failed.status}`) : t('task.done')),
            ]),
            h('ul', { className: 'ar-taskList', role: 'list', key: 'steps' },
              group.steps.map((step) => h('li', { className: 'ar-taskRow', key: step.id }, [
                h('span', { 'aria-hidden': true, key: 'badge' }, h(RuntimeBadge, { runtimeId: step.runtimeId })),
                h('div', { className: 'ar-taskMain', key: 'main' }, [
                  h('div', { className: 'ar-taskHead', key: 'head' }, [
                    h('span', { className: 'ar-crName', key: 'runtime' }, nameOf(step.runtimeId)),
                    h('span', { className: `ar-taskStatus ar-taskStatus--${step.status}`, key: 'status' }, t(`task.${step.status}`)),
                    h('span', { className: 'ar-taskTime', key: 'time' }, formatRelative(step.createdAt, now)),
                  ]),
                  h('div', { className: 'ar-taskPrompt', key: 'prompt', title: step.prompt }, step.prompt),
                  typeof step.error === 'string' && step.error !== ''
                    ? h('div', { className: 'ar-taskError', key: 'error' }, step.error) : null,
                  typeof step.result === 'string' && step.result !== ''
                    ? h(TaskResult, { result: step.result, key: 'result' }) : null,
                  step.runtimeId === 'dsh' && step.sessionId
                    ? h('div', { className: 'ar-deckBar', key: 'actions' }, h('button', {
                      type: 'button', className: 'ar-btn',
                      onClick: () => onOpen({ id: 'dsh', name: nameOf(step.runtimeId) }, { sessionId: step.sessionId }),
                    }, t('deck.openSession'))) : null,
                ]),
              ]))),
          ]);
        }),
        h(TaskRows, { tasks: singles, now, chainOf, nameOf, onOpen, store, key: 'singles' }),
      ]);
    }

    /** The stored face, seeded from the pre-deck comb/list pair. */
    function readView() {
      try {
        const stored = localStorage.getItem(VIEW_KEY);
        if (stored === 'hive' || stored === 'list' || stored === 'deck' || stored === 'usage') return stored;
        return localStorage.getItem(HIVE_KEY) === '0' ? 'list' : 'hive';
      } catch {
        return 'hive';
      }
    }

    function TaskDeck(props) {
      const { runtimes, tasks, chains, automations, now, onOpen, store } = props;
      const [runtimeId, setRuntimeId] = useState('dsh');
      const [prompt, setPrompt] = useState('');
      const [busy, setBusy] = useState(false);
      const [chainInput, setChainInput] = useState('');
      const [chainDraft, setChainDraft] = useState(null);
      const [autoDraft, setAutoDraft] = useState(null);

      const nameOf = (id) => {
        const runtime = runtimes.find((row) => row.id === id);
        return runtime !== undefined ? runtime.name : id;
      };
      const targets = DECK_TARGETS.filter((id) => id === 'dsh'
        || runtimes.some((row) => row.id === id && row.installed === true));
      const activeTasks = tasks.filter(taskIsActive)
        .sort((a, b) => Number(b.status === 'waiting') - Number(a.status === 'waiting'));
      const finishedTasks = tasks.filter((task) => !taskIsActive(task));
      const errorOf = (response) => (response && response.error) || t('deck.unknownError');

      const dispatch = async () => {
        const text = prompt.trim();
        if (text === '' || busy) return;
        setBusy(true);
        const response = await store.sendAction('dispatch', runtimeId, '', { prompt: text });
        setBusy(false);
        if (response && response.ok === true) {
          setPrompt('');
          store.showMessage(t('deck.sent'));
        } else {
          store.showMessage(t('deck.sendFailed', { error: errorOf(response) }));
        }
      };

      const runChainNow = async (chain) => {
        const response = await store.sendAction('runChain', '', '', { chainId: chain.id, input: chainInput });
        if (response !== null && response.ok !== true) {
          store.showMessage(t('deck.runFailed', { error: errorOf(response) }));
        }
      };

      const saveChain = async () => {
        const response = await store.sendAction('chain.save', '', '', { chain: chainDraft });
        if (response && response.ok === true) {
          setChainDraft(null);
          store.showMessage(t('deck.saved'));
        } else {
          store.showMessage(t('deck.sendFailed', { error: errorOf(response) }));
        }
      };

      const deleteChain = async (chain) => {
        const response = await store.sendAction('chain.delete', '', '', { chainId: chain.id });
        if (response && response.ok === true) store.showMessage(t('deck.deleted'));
      };

      const patchStep = (index, patch) => {
        setChainDraft({ ...chainDraft, steps: chainDraft.steps.map((step, at) => (at === index ? { ...step, ...patch } : step)) });
      };

      const saveAutomation = async () => {
        const draft = autoDraft;
        const payload = draft.mode === 'chain'
          ? { id: draft.id, name: draft.name, intervalMinutes: draft.intervalMinutes, enabled: draft.enabled, chainId: draft.chainId, input: draft.input }
          : { id: draft.id, name: draft.name, intervalMinutes: draft.intervalMinutes, enabled: draft.enabled, runtimeId: draft.runtimeId, prompt: draft.prompt };
        const response = await store.sendAction('automation.save', '', '', { automation: payload });
        if (response && response.ok === true) {
          setAutoDraft(null);
          store.showMessage(t('deck.saved'));
        } else {
          store.showMessage(t('deck.sendFailed', { error: errorOf(response) }));
        }
      };

      const chainOf = (id) => chains.find((row) => row.id === id);

      const chainEditor = chainDraft === null ? null : h('div', { className: 'ar-crForm', key: 'chainEditor' }, [
        h('label', { className: 'ar-crField', key: 'name' }, [
          h('span', { key: 's' }, t('deck.chainName')),
          h('input', { value: chainDraft.name, onChange: (event) => setChainDraft({ ...chainDraft, name: event.target.value }), key: 'i' }),
        ]),
        ...chainDraft.steps.map((step, index) => h('div', { className: 'ar-crItem', key: `step${index}` }, [
          h('div', { className: 'ar-deckBar', key: 'bar' }, [
            h('select', {
              value: step.runtimeId, key: 'sel', 'aria-label': t('deck.stepRuntime'),
              onChange: (event) => patchStep(index, { runtimeId: event.target.value }),
            }, CHAIN_TARGETS.map((id) => h('option', { value: id, key: id }, nameOf(id)))),
            chainDraft.steps.length > 1
              ? h('button', {
                  type: 'button', className: 'ar-btn', key: 'rm', 'aria-label': t('deck.removeStep', { n: index + 1 }),
                  onClick: () => setChainDraft({ ...chainDraft, steps: chainDraft.steps.filter((_, at) => at !== index) }),
                }, '−')
              : null,
            index > 0
              ? h('button', {
                  type: 'button', className: 'ar-btn', key: 'up', 'aria-label': t('deck.moveStepUp', { n: index + 1 }),
                  onClick: () => setChainDraft({
                    ...chainDraft,
                    steps: [...chainDraft.steps.slice(0, index - 1), chainDraft.steps[index], chainDraft.steps[index - 1], ...chainDraft.steps.slice(index + 1)],
                  }),
                }, '↑')
              : null,
            index < chainDraft.steps.length - 1
              ? h('button', {
                  type: 'button', className: 'ar-btn', key: 'down', 'aria-label': t('deck.moveStepDown', { n: index + 1 }),
                  onClick: () => setChainDraft({
                    ...chainDraft,
                    steps: [...chainDraft.steps.slice(0, index), chainDraft.steps[index + 1], chainDraft.steps[index], ...chainDraft.steps.slice(index + 2)],
                  }),
                }, '↓')
              : null,
            h('button', {
              type: 'button', className: 'ar-btn', key: 'dup', 'aria-label': t('deck.duplicateStep', { n: index + 1 }),
              onClick: () => setChainDraft({
                ...chainDraft,
                steps: [...chainDraft.steps.slice(0, index + 1), { ...chainDraft.steps[index] }, ...chainDraft.steps.slice(index + 1)],
              }),
            }, '⧉'),
          ]),
          h('textarea', {
            className: 'ar-stepPrompt', value: step.prompt, rows: 2, key: 'ta',
            'aria-label': t('deck.stepPrompt'), placeholder: t('deck.stepPrompt'),
            onChange: (event) => patchStep(index, { prompt: event.target.value }),
          }),
        ])),
        h('div', { className: 'ar-crActions', key: 'actions' }, [
          h('button', {
            type: 'button', className: 'ar-btn', key: 'add',
            onClick: () => setChainDraft({ ...chainDraft, steps: [...chainDraft.steps, { runtimeId: 'dsh', prompt: '' }] }),
          }, t('deck.addStep')),
          h('button', { type: 'button', className: 'ar-btn ar-btn--primary', onClick: () => { void saveChain(); }, key: 'save' }, t('deck.save')),
          h('button', { type: 'button', className: 'ar-btn', onClick: () => setChainDraft(null), key: 'cancel' }, t('deck.cancel')),
        ]),
      ]);

      const autoEditor = autoDraft === null ? null : h('div', { className: 'ar-crForm', key: 'autoEditor' }, [
        h('label', { className: 'ar-crField', key: 'name' }, [
          h('span', { key: 's' }, t('deck.autoName')),
          h('input', { value: autoDraft.name, onChange: (event) => setAutoDraft({ ...autoDraft, name: event.target.value }), key: 'i' }),
        ]),
        h('label', { className: 'ar-crField', key: 'interval' }, [
          h('span', { key: 's' }, t('deck.autoInterval')),
          h('input', {
            type: 'number', min: 1, value: autoDraft.intervalMinutes, key: 'i',
            onChange: (event) => setAutoDraft({ ...autoDraft, intervalMinutes: Number(event.target.value) || 0 }),
          }),
        ]),
        h('label', { className: 'ar-crField', key: 'mode' }, [
          h('span', { key: 's' }, t('deck.autoTarget')),
          h('select', {
            value: autoDraft.mode, key: 'sel',
            onChange: (event) => setAutoDraft({
              ...autoDraft,
              mode: event.target.value === 'chain' ? 'chain' : 'task',
              runtimeId: event.target.value === 'chain' ? autoDraft.runtimeId : (targets.indexOf(autoDraft.runtimeId) === -1 ? 'dsh' : autoDraft.runtimeId),
              chainId: event.target.value === 'chain' && autoDraft.chainId === '' && chains.length > 0 ? chains[0].id : autoDraft.chainId,
            }),
          }, [
            h('option', { value: 'task', key: 'task' }, t('deck.autoMode.task')),
            h('option', { value: 'chain', key: 'chain' }, t('deck.autoMode.chain')),
          ]),
        ]),
        autoDraft.mode === 'chain'
          ? [
              h('label', { className: 'ar-crField', key: 'chain' }, [
                h('span', { key: 's' }, t('deck.chains')),
                h('select', {
                  value: autoDraft.chainId, key: 'sel',
                  onChange: (event) => setAutoDraft({ ...autoDraft, chainId: event.target.value }),
                }, chains.map((chain) => h('option', { value: chain.id, key: chain.id }, chain.name))),
              ]),
              h('label', { className: 'ar-crField', key: 'input' }, [
                h('span', { key: 's' }, t('deck.autoInput')),
                h('textarea', {
                  value: autoDraft.input, rows: 2, key: 'ta',
                  onChange: (event) => setAutoDraft({ ...autoDraft, input: event.target.value }),
                }),
              ]),
            ]
          : [
              h('label', { className: 'ar-crField', key: 'runtime' }, [
                h('span', { key: 's' }, t('deck.runtime')),
                h('select', {
                  value: autoDraft.runtimeId, key: 'sel',
                  onChange: (event) => setAutoDraft({ ...autoDraft, runtimeId: event.target.value }),
                }, targets.map((id) => h('option', { value: id, key: id }, nameOf(id)))),
              ]),
              h('label', { className: 'ar-crField', key: 'prompt' }, [
                h('span', { key: 's' }, t('deck.prompt')),
                h('textarea', {
                  value: autoDraft.prompt, rows: 2, key: 'ta',
                  onChange: (event) => setAutoDraft({ ...autoDraft, prompt: event.target.value }),
                }),
              ]),
            ],
        h('div', { className: 'ar-crActions', key: 'actions' }, [
          h('button', { type: 'button', className: 'ar-btn ar-btn--primary', onClick: () => { void saveAutomation(); }, key: 'save' }, t('deck.save')),
          h('button', { type: 'button', className: 'ar-btn', onClick: () => setAutoDraft(null), key: 'cancel' }, t('deck.cancel')),
        ]),
      ]);

      return h('div', { className: 'ar-deck' }, [
        h('section', { className: 'ar-deckSection', 'aria-label': t('deck.active'), key: 'active' }, [
          h('h3', { className: 'ar-crTitle ar-deckHeading', key: 'title' }, [
            t('deck.active'),
            h('span', { className: 'ar-deckCount', key: 'count' }, `(${activeTasks.length})`),
          ]),
          activeTasks.length === 0
            ? h('div', { className: 'ar-crEmpty', key: 'empty' }, t('deck.activeEmpty'))
            : h(TaskRows, { tasks: activeTasks, now, chainOf, nameOf, onOpen, store, key: 'rows' }),
        ]),
        h('div', { className: 'ar-deckSection', key: 'composer' }, [
          h('h3', { className: 'ar-crTitle ar-deckHeading', key: 't' }, t('deck.title')),
          h('div', { className: 'ar-crHint', key: 'h' }, t('deck.hint')),
          h('div', { className: 'ar-deckComposer', key: 'form' }, [
            h('label', { className: 'ar-crField', key: 'runtime' }, [
              h('span', { key: 's' }, t('deck.runtime')),
              h('select', {
                value: runtimeId, disabled: busy, key: 'sel',
                onChange: (event) => setRuntimeId(event.target.value),
              }, targets.map((id) => h('option', { value: id, key: id }, nameOf(id)))),
            ]),
            h('label', { className: 'ar-crField', key: 'prompt' }, [
              h('span', { key: 's' }, t('deck.prompt')),
              h('textarea', {
                value: prompt, disabled: busy, rows: 3, key: 'ta', placeholder: t('deck.prompt'),
                onChange: (event) => setPrompt(event.target.value),
              }),
            ]),
            h('div', { className: 'ar-crActions', key: 'actions' }, [
              DECK_BLIND.indexOf(runtimeId) !== -1
                ? h('span', { className: 'ar-crHint', key: 'ff' }, t('deck.fireNote'))
                : null,
              h('button', {
                type: 'button', className: 'ar-btn ar-btn--primary', disabled: busy || prompt.trim() === '',
                onClick: () => { void dispatch(); }, key: 'btn',
              }, busy ? t('deck.sending') : t('deck.send')),
            ]),
          ]),
        ]),
        h(DeckFold, { title: t('deck.history'), count: finishedTasks.length, key: 'history' }, [
          finishedTasks.length === 0
            ? h('div', { className: 'ar-crEmpty', key: 'empty' }, t('deck.tasksEmpty'))
            : h(ChainHistory, { tasks: finishedTasks, now, chainOf, nameOf, onOpen, store, key: 'rows' }),
          finishedTasks.length > 0 ? h('div', { className: 'ar-deckBar', key: 'actions' }, h('button', {
            type: 'button', className: 'ar-btn', onClick: () => { void store.sendAction('task.clear', '', '', {}); },
          }, t('deck.clear'))) : null,
        ]),
        h(DeckFold, { title: t('deck.chains'), count: chains.length, key: 'chains' }, [
          h('div', { className: 'ar-deckBar', key: 'head' }, [
            h('button', {
              type: 'button', className: 'ar-btn', key: 'new',
              onClick: () => setChainDraft({ id: '', name: '', steps: [{ runtimeId: 'dsh', prompt: '' }] }),
            }, t('deck.newChain')),
          ]),
          chains.length === 0 && chainDraft === null
            ? h('div', { className: 'ar-crEmpty', key: 'empty' }, t('deck.chainsEmpty'))
            : null,
          chainEditor,
          chains.length > 0
            ? h('div', { className: 'ar-deckBar', key: 'inputBar' }, [
                h('input', {
                  className: 'ar-crInlineInput', value: chainInput, key: 'i', placeholder: t('deck.chainInput'),
                  'aria-label': t('deck.chainInput'),
                  onChange: (event) => setChainInput(event.target.value),
                }),
              ])
            : null,
          h('div', { className: 'ar-crList', key: 'list' }, chains.map((chain) => h('div', { className: 'ar-crRow', key: chain.id }, [
            h('div', { className: 'ar-crRowMain', key: 'main' }, [
              h('div', { className: 'ar-crName', key: 'n' }, chain.name),
              h('div', { className: 'ar-crMeta', key: 'm' },
                chain.steps.map((step) => nameOf(step.runtimeId)).join(' → ')),
            ]),
            h('button', { type: 'button', className: 'ar-btn ar-btn--primary', key: 'run', onClick: () => { void runChainNow(chain); } }, t('deck.runChain')),
            h('button', {
              type: 'button', className: 'ar-btn', key: 'edit',
              onClick: () => setChainDraft({ id: chain.id, name: chain.name, steps: chain.steps.map((step) => ({ ...step })) }),
            }, t('deck.edit')),
            h('button', { type: 'button', className: 'ar-btn', key: 'del', onClick: () => { void deleteChain(chain); } }, t('deck.delete')),
          ]))),
        ]),
        h(DeckFold, { title: t('deck.automations'), count: automations.length, key: 'automations' }, [
          h('div', { className: 'ar-deckBar', key: 'head' }, [
            h('button', {
              type: 'button', className: 'ar-btn', key: 'new',
              onClick: () => setAutoDraft({
                id: '', name: '', intervalMinutes: 60, mode: 'task', runtimeId: 'dsh', prompt: '', chainId: '', input: '', enabled: true,
              }),
            }, t('deck.newAutomation')),
          ]),
          automations.length === 0 && autoDraft === null
            ? h('div', { className: 'ar-crEmpty', key: 'empty' }, t('deck.autosEmpty'))
            : null,
          autoEditor,
          h('div', { className: 'ar-crList', key: 'list' }, automations.map((automation) => h('div', { className: 'ar-crRow', key: automation.id }, [
            h('div', { className: 'ar-crRowMain', key: 'main' }, [
              h('div', { className: 'ar-crName', key: 'n' }, automation.name),
              h('div', { className: 'ar-crMeta', key: 'm' }, [
                automation.chainId !== undefined && automation.chainId !== ''
                  ? `${t('deck.autoMode.chain')} · ${(chainOf(automation.chainId) || { name: automation.chainId }).name}`
                  : `${t('deck.autoMode.task')} · ${nameOf(automation.runtimeId)}`,
                ` · ${t('deck.autoInterval')}: ${automation.intervalMinutes}`,
                automation.lastRunAt > 0 ? ` · ${t('deck.autoRan', { when: formatRelative(automation.lastRunAt, now) })}` : '',
              ].join('')),
            ]),
            h('button', {
              type: 'button', className: `ar-btn${automation.enabled === true ? ' ar-btn--primary' : ''}`, key: 'toggle',
              onClick: () => { void store.sendAction('automation.save', '', '', { automation: { ...automation, enabled: automation.enabled !== true } }); },
            }, automation.enabled === true ? t('deck.autoEnabled') : t('deck.autoDisabled')),
            h('button', {
              type: 'button', className: 'ar-btn', key: 'edit',
              onClick: () => setAutoDraft({
                id: automation.id,
                name: automation.name,
                intervalMinutes: automation.intervalMinutes,
                mode: automation.chainId !== undefined && automation.chainId !== '' ? 'chain' : 'task',
                runtimeId: automation.runtimeId || 'dsh',
                prompt: automation.prompt || '',
                chainId: automation.chainId || '',
                input: automation.input || '',
                enabled: automation.enabled === true,
              }),
            }, t('deck.edit')),
            h('button', {
              type: 'button', className: 'ar-btn', key: 'del',
              onClick: () => { void store.sendAction('automation.delete', '', '', { automationId: automation.id }); },
            }, t('deck.delete')),
          ]))),
        ]),
      ]);
    }

    function UsageBoard({ runtimes, focusedRuntime }) {
      const groups = new Map();
      const noData = [];
      for (const runtime of runtimes) {
        if (runtime.installed !== true) continue;
        const readings = usageGroupsOf(runtime);
        if (readings.length === 0) noData.push(runtime.name);
        for (const { id, label, readings: figures } of readings) {
          if (!groups.has(id)) groups.set(id, { id, label, rows: [] });
          groups.get(id).rows.push({ runtime, figures });
        }
      }
      return h('div', { className: 'ar-deck' }, [
        h('div', { key: 'head' }, [
          h('h3', { className: 'ar-crTitle ar-deckHeading', key: 't' },
            focusedRuntime ? t('usage.runtimeTitle', { name: focusedRuntime }) : t('usage.title')),
          h('div', { className: 'ar-crHint', key: 'h' }, t('usage.hint')),
        ]),
        ...[...groups.values()].map(({ id, label, rows }) => h('section', { className: 'ar-deckSection', 'aria-label': label, key: id }, [
          h('h4', { className: 'ar-crName ar-deckHeading', key: 'heading' }, label),
          ...rows.map(({ runtime, figures }) => h('div', { className: 'ar-usageRow', key: runtime.id }, [
            h('span', { 'aria-hidden': true, key: 'badge' }, h(RuntimeBadge, { runtimeId: runtime.id })),
            h('div', { className: 'ar-usageFigures', key: 'main' }, [
              h('div', { className: 'ar-crName', key: 'n' }, runtime.name),
              h('dl', { className: 'ar-usageReadings', key: 'figures' }, figures.map(({ label: readingLabel, amount }, index) =>
                h('div', { key: `${readingLabel}:${index}` }, [
                  h('dt', { key: 'label' }, readingLabel),
                  h('dd', { key: 'value' }, String(amount)),
                ]))),
            ]),
          ])),
        ])),
        groups.size === 0 ? h('div', { className: 'ar-crEmpty', key: 'empty' }, t('usage.none')) : null,
        noData.length > 0 && groups.size > 0 ? h('div', { className: 'ar-crHint', key: 'noData' },
          `${t('usage.noData')}: ${noData.join(' · ')}`) : null,
      ]);
    }

    function ConsolePanel(props) {
      const { ctx, useSessions } = props;
      const storeState = useStore();
      const now = useNow(CLOCK_MS);
      const [expanded, setExpanded] = useState({});
      // The honeycomb stays the default face; the task deck and usage board
      // joined the same switch, and the stored choice survives reloads.
      const [view, setView] = useState(readView);
      const [hexPick, setHexPick] = useState(null);
      const [hiveMode, setHiveMode] = useState(() => {
        try { return localStorage.getItem(HIVE_METRIC_KEY) === 'usage' ? 'usage' : 'state'; }
        catch { return 'state'; }
      });
      const writeHiveMode = (mode) => {
        setHiveMode(mode);
        try { localStorage.setItem(HIVE_METRIC_KEY, mode); } catch { /* ignore */ }
      };
      const writeView = (next) => {
        setView(next);
        try {
          localStorage.setItem(VIEW_KEY, next);
          // Older builds persisted only the comb/list pair; keep that key
          // honest so a downgrade restores the closest face.
          if (next === 'hive' || next === 'list') localStorage.setItem(HIVE_KEY, next === 'hive' ? '1' : '0');
        } catch { /* private-mode storage can still throw */ }
      };
      // The slot's session hook carries the titles; `ctx.sessions.list` on the
      // Client has no snapshot reader.
      const sessionState = (useSessions || noopUseSessions)((state) => state);

      const runtimes = Array.isArray(storeState.snapshot.runtimes) ? storeState.snapshot.runtimes : [];
      const approvals = (Array.isArray(storeState.snapshot.approvals) ? storeState.snapshot.approvals : [])
        .filter((row) => !storeState.dismissed.has(row.approvalId))
        .sort((a, b) => (b.since || 0) - (a.since || 0));
      const deckApprovalCount = waitingTaskCount(storeState.snapshot.tasks);
      const pendingCount = approvals.length + deckApprovalCount;
      const installed = runtimes.filter((runtime) => runtime.installed === true);
      const absent = runtimes.filter((runtime) => runtime.installed !== true);
      const ordered = [...installed].sort((a, b) => {
        const rank = (runtime) => (runtime.status === 'waiting' ? 0 : runtime.status === 'running' ? 1 : runtime.status === 'error' ? 2 : 3);
        return rank(a) - rank(b);
      });
      const snapshotAge = now - (storeState.snapshot.now || 0);
      const accessibility = storeState.snapshot.accessibility === true;
      const runningCount = installed.filter((runtime) => runtime.status === 'running' || runtime.status === 'waiting').length;
      const hivePick = [...ordered, ...absent].find((runtime) => runtime.id === hexPick) || null;
      const sessionCount = installed.reduce((total, runtime) => total + (Array.isArray(runtime.sessions) ? runtime.sessions.length : 0), 0);

      const sessionTitles = useMemo(() => {
        const map = new Map();
        const byId = (sessionState && sessionState.byId) || {};
        for (const id of Object.keys(byId)) {
          const row = byId[id] || {};
          const title = typeof row.title === 'string' && row.title !== '' ? row.title : (typeof row.displayTitle === 'string' ? row.displayTitle : '');
          if (title !== '') map.set(id, title);
        }
        return map;
      }, [sessionState]);

      const titleOf = (id) => {
        const known = sessionTitles.get(id);
        return known !== undefined ? known : '';
      };

      const toggle = (id) => setExpanded((current) => ({ ...current, [id]: current[id] !== true }));
      const open = async (runtime, session) => {
        const sessionId = session ? session.sessionId : (runtime.active !== null && typeof runtime.active === 'object' ? runtime.active.sessionId : '');
        if (runtime.id === 'dsh') {
          try {
            if (ctx.uiWorkspace && typeof ctx.uiWorkspace.openSession === 'function') ctx.uiWorkspace.openSession(sessionId);
            else if (ctx.sidebarRight && typeof ctx.sidebarRight.openResource === 'function') ctx.sidebarRight.openResource(`dsh-resource://subagentchat/session/${encodeURIComponent(sessionId)}`);
            else return;
            return;
          } catch {
            // Fall through to the message.
          }
        }
        const result = await storeState.sendAction('open', runtime.id, sessionId);
        if (result && result.ok === true) storeState.showMessage(t('action.opened', { name: runtime.name }));
        else storeState.showMessage(t('action.openFailed', { name: runtime.name }));
      };
      const interrupt = async (runtime, session) => {
        const sessionId = session ? session.sessionId : '';
        if (sessionId === '') {
          storeState.showMessage(t('action.interruptUnsupported'));
          return;
        }
        const result = await storeState.sendAction('interrupt', runtime.id, sessionId);
        if (result && result.ok === true) storeState.showMessage(t('action.interrupted', { name: runtime.name }));
        else if (result && result.error === 'not-supported') storeState.showMessage(t('action.interruptUnsupported'));
        else storeState.showMessage(t('action.interruptFailed', { name: runtime.name }));
      };
      const review = async (row) => {
        const runtime = runtimes.find((item) => item.id === row.runtimeId);
        if (runtime === undefined) return;
        await open(runtime, { sessionId: row.sessionId });
      };
      const toggleNotifications = async () => {
        if (storeState.notifyEnabled) {
          storeState.notifyEnabled = false;
          try { localStorage.setItem(NOTIFY_KEY, '0'); } catch { /* ignore */ }
          storeState.emit();
          return;
        }
        await storeState.enableNotifications();
        try { localStorage.setItem(NOTIFY_KEY, storeState.notifyEnabled ? '1' : '0'); } catch { /* ignore */ }
      };
      const toggleIntercept = async () => {
        const next = storeState.snapshot.intercept !== true;
        const result = await storeState.sendAction('setIntercept', '', '', { enabled: next });
        if (result && result.ok === true) storeState.showMessage(t(next ? 'action.interceptOn' : 'action.interceptOff'));
      };
      const decide = async (row, decision) => {
        if (row.decisionId !== undefined) {
          const result = await storeState.sendAction('decide', 'dsh', '', { decisionId: row.decisionId, decision });
          if (result && result.ok !== true) storeState.showMessage(t('action.decisionFailed', { name: row.runtimeName }));
          return;
        }
        const result = await storeState.sendAction('approveExternal', row.runtimeId, '', { decision });
        if (result && result.ok === true) storeState.showMessage(t('action.decisionSent', { name: row.runtimeName }));
        else storeState.showMessage(t('action.decisionFailed', { name: row.runtimeName }));
      };

      return h('div', { className: 'ar-root' }, [
        h('style', { dangerouslySetInnerHTML: { __html: CSS + CREDENTIALS_CSS + DECK_CSS }, key: 'style' }),
        h('div', { className: 'ar-header', key: 'header' }, [
          h('div', { className: 'ar-titleBlock', key: 'titleBlock' }, [
            h('span', { className: 'ar-title', key: 'title', role: 'heading', 'aria-level': 2 }, t('panel')),
            h('span', { className: 'ar-meta', key: 'meta' },
              `${t('header.runtimes', { count: installed.length })} · ${t('header.pending', { count: pendingCount })}${snapshotAge > POLL_MS * 4 ? ` · ${t('header.offline')}` : ''}`),
          ]),
          h('div', { className: 'ar-headerActions', key: 'actions' }, [
            ...[['hive', '⬢', 'header.hive'], ['list', '☰', 'header.list'], ['deck', '⚡', 'header.deck'], ['usage', '◔', 'header.usage']]
              .map(([id, glyph, labelKey]) => h('button', {
                type: 'button',
                className: `ar-iconBtn${view === id ? ' ar-iconBtn--on' : ''}`,
                key: id,
                title: t(labelKey),
                'aria-label': t(labelKey),
                'aria-pressed': view === id,
                onClick: () => { setHexPick(null); writeView(id); },
              }, glyph)),
            h('button', {
              type: 'button',
              className: `ar-iconBtn${storeState.snapshot.intercept === true ? ' ar-iconBtn--on' : ''}`,
              key: 'intercept',
              title: storeState.snapshot.intercept === true ? t('header.interceptOn') : t('header.intercept'),
              'aria-label': storeState.snapshot.intercept === true ? t('header.interceptOn') : t('header.intercept'),
              'aria-pressed': storeState.snapshot.intercept === true,
              onClick: () => { void toggleIntercept(); },
            }, h(ShieldIcon, { on: storeState.snapshot.intercept === true })),
            h('button', {
              type: 'button', className: 'ar-iconBtn', key: 'notify',
              title: storeState.notifyEnabled ? t('header.notifyOn') : t('header.notify'),
              'aria-label': storeState.notifyEnabled ? t('header.notifyOn') : t('header.notify'),
              'aria-pressed': storeState.notifyEnabled === true,
              onClick: () => { void toggleNotifications(); },
            }, storeState.notifyEnabled ? '🔔' : '🔕'),
            h('button', {
              type: 'button', className: 'ar-iconBtn', key: 'refresh',
              title: t('header.refresh'), 'aria-label': t('header.refresh'),
              onClick: () => { void storeState.refresh(); },
            }, '⟳'),
          ]),
        ]),
        h('div', { className: 'ar-scroll', key: 'scroll' }, [
          storeState.message !== null
            ? h('div', { className: 'ar-message', key: 'message', role: 'status', 'aria-live': 'polite' }, storeState.message)
            : null,
          view !== 'deck' ? h('div', { className: 'ar-stats', key: 'stats' }, [
            h('div', { className: 'ar-stat', key: 'running' }, [
              h('div', { className: 'ar-statLabel', key: 'label' }, t('stats.running')),
              h('div', { className: 'ar-statValue ar-statValue--ok', key: 'value' }, String(runningCount)),
            ]),
            h('div', { className: 'ar-stat', key: 'pending' }, [
              h('div', { className: 'ar-statLabel', key: 'label' }, t('stats.pending')),
              h('div', { className: `ar-statValue${pendingCount > 0 ? ' ar-statValue--warn' : ''}`, key: 'value' }, String(pendingCount)),
            ]),
            h('div', { className: 'ar-stat', key: 'sessions' }, [
              h('div', { className: 'ar-statLabel', key: 'label' }, t('stats.sessions')),
              h('div', { className: 'ar-statValue', key: 'value' }, String(sessionCount)),
            ]),
          ]) : null,
          h(ApprovalBanner, {
            key: 'approvals', approvals, now, titleOf,
            onReview: (row) => { void review(row); },
            onDismiss: (row) => storeState.dismiss(row.approvalId),
            onDecide: (row, decision) => { void decide(row, decision); },
          }),
          view !== 'deck' && deckApprovalCount > 0 ? h('div', { className: 'ar-approval ar-deckBar', key: 'deckApprovals' }, [
            h('span', { key: 'count' }, t('approval.deckWaiting', { count: deckApprovalCount })),
            h('button', { type: 'button', className: 'ar-btn', key: 'open', onClick: () => writeView('deck') }, t('approval.openDeck')),
          ]) : null,
          accessibility === false && approvals.some((row) => row.runtimeId !== 'dsh')
            ? h('div', { className: 'ar-message', key: 'accessibility' }, t('approval.needsAccessibility'))
            : null,
          view !== 'deck' && view !== 'usage' && ordered.length === 0 && absent.length === 0
            ? h('div', { className: 'ar-empty', key: 'empty' }, [
              h('div', { className: 'ar-emptyTitle', key: 'title' }, t('empty.title')),
              h('div', { key: 'body' }, t('empty.body')),
            ])
            : (view === 'hive'
              ? h('div', { className: 'ar-hiveWrap', key: 'hiveWrap' }, [
                h('div', { className: 'ar-hiveModes', role: 'group', 'aria-label': t('hive.modes'), key: 'modes' },
                  ['state', 'usage'].map((mode) => h('button', {
                    type: 'button', className: `ar-btn${hiveMode === mode ? ' ar-btn--primary' : ''}`,
                    key: mode, 'aria-pressed': hiveMode === mode, onClick: () => writeHiveMode(mode),
                  }, t(`hive.${mode}`)))),
                h(Hive, {
                  key: 'hive', runtimes: [...ordered, ...absent], selectedId: hexPick, mode: hiveMode,
                  onSelect: (id) => { setHexPick((current) => (current === id ? null : id)); },
                }),
                hivePick === null
                  ? h('div', { className: 'ar-hiveHint', key: 'hint' }, t(hiveMode === 'usage' ? 'hive.usageHint' : 'hive.hint'))
                  : hiveMode === 'usage'
                    ? h(UsageBoard, { key: `usage:${hivePick.id}`, runtimes: [hivePick], focusedRuntime: hivePick.name })
                    : (hivePick.id === 'axon'
                      ? h(AxonCard, { key: hivePick.id, runtime: hivePick, now })
                      : h(RuntimeCard, {
                        key: hivePick.id, runtime: hivePick, now,
                        expanded: hivePick.installed === true,
                        sessionTitle: titleOf,
                        onToggle: () => { setHexPick(null); },
                        onOpen: (target, session) => { void open(target, session); },
                        onInterrupt: (target, session) => { void interrupt(target, session); },
                      })),
              ])
              : view === 'deck'
                ? h(TaskDeck, {
                  key: 'deck',
                  runtimes,
                  tasks: Array.isArray(storeState.snapshot.tasks) ? storeState.snapshot.tasks : [],
                  chains: Array.isArray(storeState.snapshot.chains) ? storeState.snapshot.chains : [],
                  automations: Array.isArray(storeState.snapshot.automations) ? storeState.snapshot.automations : [],
                  now,
                  onOpen: (target, session) => { void open(target, session); },
                  store: storeState,
                })
                : view === 'usage'
                  ? h(UsageBoard, { key: 'usage', runtimes })
                  : h('div', { className: 'ar-grid', key: 'grid' }, [
                    ...ordered.map((runtime) => (runtime.id === 'axon'
                      ? h(AxonCard, { key: runtime.id, runtime, now })
                      : h(RuntimeCard, {
                        key: runtime.id, runtime, now,
                        expanded: expanded[runtime.id] === true,
                        sessionTitle: titleOf,
                        onToggle: toggle,
                        onOpen: (target, session) => { void open(target, session); },
                        onInterrupt: (target, session) => { void interrupt(target, session); },
                      }))),
                    ...absent.map((runtime) => h(RuntimeCard, {
                      key: runtime.id, runtime, now,
                      expanded: false,
                      sessionTitle: titleOf,
                      onToggle: () => {},
                      onOpen: () => {},
                      onInterrupt: () => {},
                    })),
                  ])),
          h(ActivityFeed, {
            key: 'activity',
            events: Array.isArray(storeState.snapshot.activity) ? storeState.snapshot.activity : [],
            now,
          }),
        ]),
      ]);
    }

    function ReminderToast() {
      const storeState = useStore();
      const reminder = storeState.reminder;
      useEffect(() => () => {
        if (storeState.reminderTimer !== undefined) clearTimeout(storeState.reminderTimer);
      }, []);
      /* The live region must exist before the reminder text arrives — a region
         that mounts together with its content is not reliably announced. Keep it
         always present and visually hidden, and inject the text on change. */
      const announcement = reminder === null ? '' : `${t('reminder.title')} · ${reminder.runtimeName}. ${reminder.reason}`;
      return h('div', { className: 'ar-toastWrap' }, [
        h('style', { dangerouslySetInnerHTML: { __html: TOAST_CSS }, key: 'style' }),
        h('div', { className: 'ar-axonLabel', key: 'live', role: 'status', 'aria-live': 'polite' }, announcement),
        reminder === null ? null : h('div', { className: 'ar-toast', key: 'toast' }, [
          h('div', { className: 'ar-toastHead', key: 'head' }, [
            h('div', { key: 'text' }, [
              h('div', { className: 'ar-toastTitle', key: 'title' }, `${t('reminder.title')} · ${reminder.runtimeName}`),
              h('div', { className: 'ar-toastBody', key: 'body' }, reminder.reason),
            ]),
            h('button', {
              type: 'button', className: 'ar-btn ar-btn--icon ar-toastClose', key: 'close',
              onClick: () => storeState.clearReminder(),
            }, '✕'),
          ]),
          h('div', { className: 'ar-toastActions', key: 'actions' }, (
            reminder.actionable === true
              ? [
                  h('button', {
                    type: 'button', className: 'ar-btn ar-btn--primary', key: 'allow',
                    onClick: () => {
                      void storeState.sendAction('decide', 'dsh', '', { decisionId: reminder.decisionId, decision: 'allowed-once' });
                      storeState.clearReminder();
                    },
                  }, t('approval.allowOnce')),
                  h('button', {
                    type: 'button', className: 'ar-btn', key: 'reject',
                    onClick: () => {
                      void storeState.sendAction('decide', 'dsh', '', { decisionId: reminder.decisionId, decision: 'rejected' });
                      storeState.clearReminder();
                    },
                  }, t('approval.reject')),
                ]
              : [
                  h('button', {
                    type: 'button', className: 'ar-btn ar-btn--primary', key: 'review',
                    onClick: () => {
                      const runtime = (storeState.snapshot.runtimes || []).find((row) => row.id === reminder.runtimeId);
                      if (runtime !== undefined) {
                        const sessionId = reminder.sessionId || (runtime.active !== null && typeof runtime.active === 'object' ? runtime.active.sessionId : '');
                        void storeState.sendAction('open', runtime.id, sessionId).then((result) => {
                          if (result && result.ok === true) storeState.showMessage(t('action.opened', { name: runtime.name }));
                        });
                      }
                      storeState.clearReminder();
                    },
                  }, t('approval.review')),
                ]
          )),
        ]),
      ]);
    }

    /* ---------------------------------------------------------------- */
    /* registration                                                     */
    /* ---------------------------------------------------------------- */

    return {
      inject: ['slots', 'locale', 'sessions', 'uiWorkspace'],
      apply(ctx) {
        t = ctx.locale.bind(NS);
        ctx.effect(() => ctx.locale.register(NS, dictionaries), 'agent-runtimes: dictionaries');

        ctx.effect(() => {
          store.start();
          return () => store.stop();
        }, 'agent-runtimes: store');

        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main', key: PANEL_ID, locale: NS,
          inject: () => ({ ctx }),
        }, ConsolePanel));

        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist', id: PANEL_ID, order: 28, locale: NS,
          label: () => t('panel'),
        }, PanelIcon));

        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay', id: 'agent-runtimes.reminder', order: 90,
          label: () => t('panel'),
        }, ReminderToast));

        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section', id: 'agent-runtimes-names', order: 24, locale: NS,
          label: () => t('names.nav'),
        }, AgentNamesSection));

        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section', id: 'agent-runtimes-credentials', order: 25, locale: NS,
          label: () => t('credentials.nav'),
        }, CredentialsSection));
      },
    };
  },
});
