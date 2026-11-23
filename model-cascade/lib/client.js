window.__ModuleLoader__.load({
  id: '@local/model-cascade',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useEffect, useRef, useState } = React;

    const NS = 'model-cascade';
    const PANEL_ID = 'model-cascade';
    const API = '/api/model-cascade';
    const MAX_PROMPT_CHARS = 20000;

    const DEFAULT_SETTINGS = {
      enabled: true,
      mode: 'route',
      planReview: false,
      routeEscalate: false,
      decision: { provider: '', model: '' },
      complex: { provider: '', model: '' },
      simple: { provider: '', model: '' },
      strategy: { provider: '', model: '' },
      executor: { provider: '', model: '' },
    };

    const CSS = `
.mc-root { flex: 1 1 auto; min-height: 0; display: flex; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-size: 14px; }
.mc-root *, .mc-root *::before, .mc-root *::after { box-sizing: border-box; }
.mc-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 18px 22px 28px; }
.mc-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; margin-bottom: 14px; }
.mc-title { margin: 0; font-size: 20px; font-weight: 650; line-height: 26px; letter-spacing: -0.015em; }
.mc-subtitle { margin: 3px 0 0; font-size: 12.5px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.mc-card { border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); padding: 14px 16px; margin-bottom: 12px; }
.mc-cardTitle { margin: 0 0 11px; font-size: 11.5px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--dsw-alias-label-secondary); }
.mc-field { margin-bottom: 11px; }
.mc-field:last-of-type { margin-bottom: 0; }
.mc-label { display: block; font-size: 12.5px; line-height: 18px; margin-bottom: 5px; }
.mc-picker { display: flex; gap: 8px; }
.mc-picker .mc-select { flex: 1 1 0; min-width: 0; }
.mc-select, .mc-textarea { width: 100%; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; line-height: 20px; padding: 6px 9px; outline: none; }
.mc-select:focus-visible, .mc-textarea:focus-visible { border-color: var(--dsw-alias-brand-primary); }
.mc-select:disabled { opacity: 0.55; cursor: default; }
.mc-textarea { min-height: 74px; resize: vertical; margin-bottom: 10px; }
.mc-textarea::placeholder { color: var(--dsw-alias-label-secondary); }
.mc-runRow { display: flex; align-items: center; gap: 12px; }
.mc-button { border: none; border-radius: 9px; background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); font: inherit; font-size: 13.5px; font-weight: 550; line-height: 20px; padding: 8px 16px; cursor: pointer; }
.mc-button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.mc-button:disabled { opacity: 0.45; cursor: default; }
.mc-hint { margin: 9px 0 0; font-size: 11.5px; line-height: 17px; color: var(--dsw-alias-label-secondary); }
.mc-runRow .mc-hint { margin: 0; }
.mc-error { margin: 0; font-size: 12.5px; line-height: 18px; color: var(--dsw-alias-state-error-primary); }
.mc-notice { margin: 0; font-size: 12.5px; line-height: 18px; color: var(--dsw-alias-state-success-primary); }
.mc-empty { padding: 20px 10px; text-align: center; font-size: 12.5px; line-height: 19px; color: var(--dsw-alias-label-secondary); }
.mc-loading { padding: 30px 12px; text-align: center; font-size: 12.5px; line-height: 19px; color: var(--dsw-alias-label-secondary); }
.mc-switch { position: relative; width: 40px; height: 22px; flex: none; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); cursor: pointer; padding: 0; }
.mc-switch:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.mc-switchKnob { position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: var(--dsw-alias-label-secondary); transition: transform 0.15s ease, background 0.15s ease; }
.mc-switchOn { background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); }
.mc-switchOn .mc-switchKnob { transform: translateX(18px); background: var(--dsw-alias-bg-base); }
.mc-flow { display: flex; flex-direction: column; align-items: center; padding: 4px 0 2px; }
.mc-node { min-width: 168px; max-width: 100%; text-align: center; padding: 8px 14px; border-radius: 10px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); }
.mc-nodeTitle { font-size: 13px; font-weight: 600; line-height: 18px; }
.mc-nodeSub { margin-top: 2px; font-size: 11px; line-height: 15px; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mc-connector { width: 2px; height: 16px; background: var(--dsw-alias-border-l2); }
.mc-branches { display: flex; gap: 26px; }
.mc-branch { display: flex; flex-direction: column; align-items: center; }
.mc-nodeActiveSimple { border-color: var(--dsw-alias-state-success-primary); background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 13%, transparent); }
.mc-nodeActiveComplex { border-color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 13%, transparent); }
.mc-resultHead { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.mc-badge { display: inline-flex; align-items: center; border-radius: 999px; padding: 2px 9px; font-size: 11.5px; font-weight: 550; line-height: 17px; }
.mc-badgeSimple { background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 16%, transparent); color: var(--dsw-alias-state-success-primary); }
.mc-badgeComplex { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 16%, transparent); color: var(--dsw-alias-brand-primary); }
.mc-badgeError { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 16%, transparent); color: var(--dsw-alias-state-error-primary); }
.mc-resultMeta { font-size: 11.5px; line-height: 17px; color: var(--dsw-alias-label-secondary); }
.mc-reason { margin: 10px 0 0; font-size: 12.5px; line-height: 19px; color: var(--dsw-alias-label-secondary); }
.mc-reasonLabel { color: var(--dsw-alias-label-primary); font-weight: 550; }
.mc-details { margin-top: 10px; }
.mc-detailsSummary { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); cursor: pointer; }
.mc-detailsSummary:hover { color: var(--dsw-alias-label-primary); }
.mc-answer { margin: 10px 0 0; padding: 10px 12px; border-radius: 9px; background: var(--dsw-alias-bg-layer-2); font: inherit; font-size: 13px; line-height: 20px; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 260px; overflow-y: auto; }
.mc-stats { display: flex; gap: 10px; flex-wrap: wrap; }
.mc-stat { flex: 1 1 96px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); padding: 9px 12px; }
.mc-statValue { font-size: 17px; font-weight: 650; line-height: 23px; }
.mc-statLabel { font-size: 11px; line-height: 15px; color: var(--dsw-alias-label-secondary); }
.mc-history { display: flex; flex-direction: column; gap: 4px; }
.mc-historyRow { display: flex; align-items: center; gap: 10px; width: 100%; padding: 6px 8px; border: none; border-radius: 8px; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.mc-historyRow:hover { background: var(--dsw-alias-bg-layer-2); }
.mc-historyRow:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
.mc-historyActive { background: var(--dsw-alias-bg-layer-2); box-shadow: inset 2px 0 0 var(--dsw-alias-brand-primary); }
.mc-cardHead { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 11px; }
.mc-cardHead .mc-cardTitle { margin: 0; }
.mc-linkButton { border: none; border-radius: 6px; background: none; padding: 2px 5px; font: inherit; font-size: 11.5px; line-height: 17px; color: var(--dsw-alias-label-secondary); cursor: pointer; }
.mc-linkButton:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); }
.mc-linkButton:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.mc-linkButtonArmed { color: var(--dsw-alias-state-error-primary); }
.mc-secondaryButton { border: 1px solid var(--dsw-alias-border-l2); border-radius: 9px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; font-weight: 500; line-height: 20px; padding: 8px 14px; cursor: pointer; }
.mc-secondaryButton:hover { background: var(--dsw-alias-bg-layer-2); }
.mc-secondaryButton:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.mc-secondaryButton:disabled { opacity: 0.5; cursor: default; }
.mc-actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; }
.mc-timings { display: flex; gap: 14px; flex-wrap: wrap; margin-top: 8px; font-size: 11.5px; line-height: 17px; color: var(--dsw-alias-label-secondary); }
.mc-promptText { margin: 0 0 10px; padding: 9px 11px; border-radius: 9px; border: 1px dashed var(--dsw-alias-border-l2); font-size: 12.5px; line-height: 19px; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 120px; overflow-y: auto; }
.mc-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; }
.mc-dotSimple { background: var(--dsw-alias-state-success-primary); }
.mc-dotComplex { background: var(--dsw-alias-brand-primary); }
.mc-dotError { background: var(--dsw-alias-state-error-primary); }
.mc-historyPrompt { flex: 1 1 auto; min-width: 0; font-size: 12.5px; line-height: 18px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mc-historyTime { flex: none; font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-secondary); }
.mc-headerActions { display: flex; flex-direction: column; align-items: flex-end; gap: 9px; flex: none; }
.mc-modeSwitch { display: inline-flex; border: 1px solid var(--dsw-alias-border-l2); border-radius: 9px; overflow: hidden; }
.mc-modeButton { border: none; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12px; font-weight: 550; line-height: 17px; padding: 5px 11px; cursor: pointer; }
.mc-modeButton + .mc-modeButton { border-left: 1px solid var(--dsw-alias-border-l2); }
.mc-modeButton:hover { color: var(--dsw-alias-label-primary); }
.mc-modeButton:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
.mc-modeActive { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.mc-nodeActivePlan { border-color: var(--dsw-alias-state-warn-primary); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 13%, transparent); }
.mc-badgePlan { background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 16%, transparent); color: var(--dsw-alias-state-warn-primary); }
.mc-dotPlan { background: var(--dsw-alias-state-warn-primary); }
.mc-switchRow { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 11px; }
.mc-switchRowLabel { font-size: 12.5px; line-height: 18px; }
.mc-switchRowHint { display: block; font-size: 11.5px; line-height: 16px; color: var(--dsw-alias-label-secondary); }
.mc-reviewVerdict { display: inline-flex; align-items: center; border-radius: 999px; padding: 2px 9px; font-size: 11.5px; font-weight: 550; line-height: 17px; }
.mc-reviewPass { background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 16%, transparent); color: var(--dsw-alias-state-success-primary); }
.mc-reviewRevise { background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 16%, transparent); color: var(--dsw-alias-state-warn-primary); }
.mc-escalateLink { display: flex; align-items: center; gap: 6px; margin-top: 10px; padding-top: 8px; border-top: 1px dashed var(--dsw-alias-border-l2); font-size: 11px; line-height: 15px; color: var(--dsw-alias-label-secondary); justify-content: center; }
.mc-escalateLink::before, .mc-escalateLink::after { content: ''; flex: 1 1 auto; border-top: 1px dashed var(--dsw-alias-border-l2); }
.mc-cachedNote { display: inline-flex; align-items: center; border-radius: 999px; padding: 2px 8px; font-size: 11px; font-weight: 500; line-height: 16px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); }
`;

    const dictionaries = {
      en: {
        panel: 'Model Cascade',
        subtitle: 'A strong model decides the route, then a small or strong model executes the task.',
        subtitlePlan: 'One model thinks fast and writes the strategy; the next model executes it.',
        mode: 'Cascade mode',
        modeRoute: 'Route',
        modePlan: 'Plan → execute',
        toggleRouting: 'Enable routing',
        flowTitle: 'Cascade',
        flowTitlePlan: 'Pipeline',
        router: 'Router',
        routerSub: 'reads the decision',
        task: 'Task',
        decision: 'Decision model',
        complex: 'Complex model',
        simple: 'Simple model',
        strategy: 'Strategy model',
        executor: 'Executor model',
        strategySub: 'thinks fast, writes the plan',
        executorSub: 'executes the plan',
        reviewToggle: 'Review & revise',
        reviewHint: 'After execution, the strategy model reviews the draft and can order one revision.',
        escalateToggle: 'Quality gate & escalate',
        escalateHint: 'After the simple model answers, the decision model checks it and escalates to the complex model when it falls short.',
        reviewStage: 'review',
        revisionStage: 'revision',
        gateStage: 'quality check',
        escalatedStage: 'escalated run',
        reviewSub: 'reviews the draft, can order one revision',
        reviewPassed: 'passed review',
        reviewRevised: 'revised after review',
        reviewFeedback: 'Review feedback',
        gatePassed: 'passed the quality gate',
        gateEscalated: 'escalated to the complex model',
        gateFeedback: 'Escalation reason',
        rawReview: 'Raw review',
        rawGate: 'Raw quality check',
        decisionCached: 'decision cached',
        exportHistory: 'Export',
        model: 'model',
        unset: 'Not set',
        noProviders: 'No providers available',
        modelsTitle: 'Models',
        configureHint: 'The decision model classifies each task; the complex and simple models do the work.',
        configureHintPlan: 'The strategy model writes a quick plan; the executor model follows it. Both stages always run.',
        runTitle: 'Run a task',
        promptPlaceholder: 'Describe the task…',
        run: 'Run cascade',
        running: 'Running…',
        runHint: '⌘/Ctrl + Enter to run',
        resultTitle: 'Result',
        routeSimple: 'simple',
        routeComplex: 'complex',
        routeError: 'error',
        routePlan: 'plan',
        reason: 'Reason',
        duration: 'Duration',
        usage: 'Tokens',
        planningTokens: 'planning tokens',
        statsTitle: 'Stats',
        runs: 'Runs',
        simpleRuns: 'Routed simple',
        complexRuns: 'Routed complex',
        planRuns: 'Plan-executed',
        escalatedRuns: 'Escalated',
        tokens: 'Execution tokens',
        historyTitle: 'History',
        emptyHistory: 'No runs yet. Run a task to see the cascade.',
        loading: 'Loading…',
        rawDecision: 'Raw decision',
        rawStrategy: 'Raw strategy',
        strategyStage: 'strategy',
        saved: 'Settings saved.',
        cancel: 'Cancel',
        detailTitle: 'Run detail',
        close: 'Close',
        again: 'Run again',
        detailLoading: 'Loading run…',
        noAnswer: 'No answer text.',
        decisionStage: 'decision',
        executionStage: 'execution',
        totalStage: 'total',
        avgDuration: 'Avg duration',
        simpleShare: 'Simple share',
        clearHistory: 'Clear',
        clearArmed: 'Click again to clear',
        cleared: 'History cleared.',
        llmUnavailable: 'The LLM service is unavailable in this profile.',
        justNow: 'just now',
        minutesAgo: '{count} min ago',
        hoursAgo: '{count} h ago',
        daysAgo: '{count} d ago',
      },
      zh: {
        panel: '模型级联',
        subtitle: '强模型决定路线，再由小模型或强模型执行任务。',
        subtitlePlan: '一个模型快速思考产出策略，下一级模型按策略执行。',
        mode: '级联模式',
        modeRoute: '路由',
        modePlan: '策略 → 执行',
        toggleRouting: '启用路由',
        flowTitle: '级联流程',
        flowTitlePlan: '流水线',
        router: '路由器',
        routerSub: '读取决策结果',
        task: '任务',
        decision: '决策模型',
        complex: '复杂模型',
        simple: '简单模型',
        strategy: '策略模型',
        executor: '执行模型',
        strategySub: '快速思考，产出策略',
        executorSub: '按策略执行',
        reviewToggle: '审校并修订',
        reviewHint: '执行完成后，策略模型审校草稿，不通过时触发一轮修订。',
        escalateToggle: '质检升级',
        escalateHint: '简单模型回答后，决策模型检查质量，不达标就升级到复杂模型重跑。',
        reviewStage: '审校',
        revisionStage: '修订',
        gateStage: '质检',
        escalatedStage: '升级执行',
        reviewSub: '审校草稿，可触发一轮修订',
        reviewPassed: '审校通过',
        reviewRevised: '已按审校修订',
        reviewFeedback: '审校意见',
        gatePassed: '质检通过',
        gateEscalated: '已升级到复杂模型',
        gateFeedback: '升级原因',
        rawReview: '原始审校',
        rawGate: '原始质检',
        decisionCached: '决策命中缓存',
        exportHistory: '导出',
        model: '模型',
        unset: '未设置',
        noProviders: '没有可用提供商',
        modelsTitle: '模型',
        configureHint: '决策模型负责给任务分类，复杂模型与简单模型负责执行。',
        configureHintPlan: '策略模型快速给出执行策略，执行模型据此完成任务。两个阶段始终运行。',
        runTitle: '运行任务',
        promptPlaceholder: '描述任务…',
        run: '运行级联',
        running: '运行中…',
        runHint: '⌘/Ctrl + Enter 运行',
        resultTitle: '结果',
        routeSimple: '简单',
        routeComplex: '复杂',
        routeError: '错误',
        routePlan: '策略',
        reason: '原因',
        duration: '耗时',
        usage: 'Token 数',
        planningTokens: '规划 Token',
        statsTitle: '统计',
        runs: '运行次数',
        simpleRuns: '走简单路线',
        complexRuns: '走复杂路线',
        planRuns: '策略执行',
        escalatedRuns: '质检升级',
        tokens: '执行 Token',
        historyTitle: '历史',
        emptyHistory: '还没有运行记录。运行一个任务即可看到级联效果。',
        loading: '加载中…',
        rawDecision: '原始决策',
        rawStrategy: '原始策略',
        strategyStage: '策略',
        saved: '设置已保存。',
        cancel: '取消',
        detailTitle: '运行详情',
        close: '关闭',
        again: '再次运行',
        detailLoading: '正在加载运行记录…',
        noAnswer: '没有回答内容。',
        decisionStage: '决策',
        executionStage: '执行',
        totalStage: '总计',
        avgDuration: '平均耗时',
        simpleShare: '简单占比',
        clearHistory: '清空',
        clearArmed: '再次点击确认清空',
        cleared: '历史记录已清空。',
        llmUnavailable: '当前配置文件中没有可用的 LLM 服务。',
        justNow: '刚刚',
        minutesAgo: '{count} 分钟前',
        hoursAgo: '{count} 小时前',
        daysAgo: '{count} 天前',
      },
    };

    function errorMessage(error) {
      if (error instanceof Error && error.message !== '') return error.message;
      return String(error);
    }

    /**
     * The host sanitizes settings its own way, and an older host half may be
     * running behind the refreshed client (the settings it returns lack the
     * newer fields). Normalizing here keeps the panel rendering instead of
     * crashing on undefined targets.
     */
    function normalizeSettings(value) {
      const source = value === null || typeof value !== 'object' || Array.isArray(value) ? {} : value;
      const target = (entry) => (entry !== null && typeof entry === 'object' && typeof entry.provider === 'string' && typeof entry.model === 'string'
        ? { provider: entry.provider, model: entry.model }
        : { provider: '', model: '' });
      return {
        enabled: typeof source.enabled === 'boolean' ? source.enabled : true,
        mode: source.mode === 'plan' ? 'plan' : 'route',
        planReview: source.planReview === true,
        routeEscalate: source.routeEscalate === true,
        decision: target(source.decision),
        complex: target(source.complex),
        simple: target(source.simple),
        strategy: target(source.strategy),
        executor: target(source.executor),
      };
    }

    function totalTokens(usage) {
      if (usage === null || typeof usage !== 'object') return 0;
      if (Number.isFinite(usage.totalTokens)) return usage.totalTokens;
      const input = Number.isFinite(usage.inputTokens) ? usage.inputTokens : 0;
      const output = Number.isFinite(usage.outputTokens) ? usage.outputTokens : 0;
      return input + output;
    }

    function targetName(target, t) {
      if (target === null || typeof target !== 'object') return t('unset');
      const provider = typeof target.provider === 'string' ? target.provider : '';
      const model = typeof target.model === 'string' ? target.model : '';
      if (provider === '' || model === '') return t('unset');
      return `${provider}/${model}`;
    }

    /** A failed run never reaches an executor, so its route is unknown, not empty. */
    function executorLabel(run, t) {
      if (run.executorProvider === '' || run.executorModel === '') return t('unset');
      return `${run.executorProvider}/${run.executorModel}`;
    }

    function formatTime(timestamp, t) {
      const diff = Date.now() - timestamp;
      const minute = 60 * 1000;
      if (diff < minute) return t('justNow');
      if (diff < 60 * minute) return t('minutesAgo', { count: Math.floor(diff / minute) });
      if (diff < 24 * 60 * minute) return t('hoursAgo', { count: Math.floor(diff / (60 * minute)) });
      return t('daysAgo', { count: Math.floor(diff / (24 * 60 * minute)) });
    }

    function CascadeIcon({ size }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 16 16',
        fill: 'none',
        'aria-hidden': true,
        focusable: false,
        style: { display: 'block' },
      }, [
        h('circle', { cx: 8, cy: 3.2, r: 1.8, stroke: 'currentColor', strokeWidth: 1.1 }),
        h('path', { d: 'M8 5v2', stroke: 'currentColor', strokeWidth: 1.1, strokeLinecap: 'round' }),
        h('path', { d: 'M8 7c0 2.2-2.6 2-2.6 4.2V12', stroke: 'currentColor', strokeWidth: 1.1, strokeLinecap: 'round' }),
        h('path', { d: 'M8 7c0 2.2 2.6 2 2.6 4.2V12', stroke: 'currentColor', strokeWidth: 1.1, strokeLinecap: 'round' }),
        h('circle', { cx: 5.4, cy: 13.2, r: 1.6, stroke: 'currentColor', strokeWidth: 1.1 }),
        h('circle', { cx: 10.6, cy: 13.2, r: 1.6, stroke: 'currentColor', strokeWidth: 1.1 }),
      ]);
    }

    function FlowDiagram({ t, route, settings }) {
      return h('div', { className: 'mc-flow', 'aria-hidden': true }, [
        h('div', { className: 'mc-node' }, [
          h('div', { className: 'mc-nodeTitle' }, t('decision')),
          h('div', { className: 'mc-nodeSub' }, targetName(settings.decision, t)),
        ]),
        h('div', { className: 'mc-connector' }),
        h('div', { className: 'mc-node' }, [
          h('div', { className: 'mc-nodeTitle' }, t('router')),
          h('div', { className: 'mc-nodeSub' }, t('routerSub')),
        ]),
        h('div', { className: 'mc-branches' }, [
          h('div', { className: 'mc-branch' }, [
            h('div', { className: 'mc-connector' }),
            h('div', { className: route === 'complex' ? 'mc-node mc-nodeActiveComplex' : 'mc-node' }, [
              h('div', { className: 'mc-nodeTitle' }, t('complex')),
              h('div', { className: 'mc-nodeSub' }, targetName(settings.complex, t)),
            ]),
          ]),
          h('div', { className: 'mc-branch' }, [
            h('div', { className: 'mc-connector' }),
            h('div', { className: route === 'simple' ? 'mc-node mc-nodeActiveSimple' : 'mc-node' }, [
              h('div', { className: 'mc-nodeTitle' }, t('simple')),
              h('div', { className: 'mc-nodeSub' }, targetName(settings.simple, t)),
            ]),
          ]),
        ]),
        // With the quality gate on, the simple branch falls back up to the
        // strong model; drawing the dashed link keeps the diagram honest.
        settings.routeEscalate !== true ? null : h('div', { className: 'mc-escalateLink' }, [
          h('span', null, `${t('simple')} → ${t('complex')}: ${t('escalateToggle')}`),
        ]),
      ]);
    }

    /** Plan mode draws a relay instead of a branch: task → strategy → executor (+ review). */
    function PlanFlow({ t, settings, active }) {
      const nodeClass = (on) => (on && active ? 'mc-node mc-nodeActivePlan' : 'mc-node');
      return h('div', { className: 'mc-flow', 'aria-hidden': true }, [
        h('div', { className: 'mc-node' }, [
          h('div', { className: 'mc-nodeTitle' }, t('task')),
        ]),
        h('div', { className: 'mc-connector' }),
        h('div', { className: nodeClass(true) }, [
          h('div', { className: 'mc-nodeTitle' }, t('strategy')),
          h('div', { className: 'mc-nodeSub' }, targetName(settings.strategy, t)),
          h('div', { className: 'mc-nodeSub' }, t('strategySub')),
        ]),
        h('div', { className: 'mc-connector' }),
        h('div', { className: nodeClass(true) }, [
          h('div', { className: 'mc-nodeTitle' }, t('executor')),
          h('div', { className: 'mc-nodeSub' }, targetName(settings.executor, t)),
          h('div', { className: 'mc-nodeSub' }, t('executorSub')),
        ]),
        settings.planReview !== true ? null : [
          h('div', { className: 'mc-connector', key: 'c' }),
          h('div', { className: nodeClass(true), key: 'n' }, [
            h('div', { className: 'mc-nodeTitle' }, t('reviewStage')),
            h('div', { className: 'mc-nodeSub' }, t('reviewSub')),
          ]),
        ],
      ]);
    }

    function TargetPicker({ t, id, label, value, providers, models, onChange }) {
      // Belt and braces: a malformed settings payload must not crash the tree.
      const current = value === null || typeof value !== 'object' ? { provider: '', model: '' } : value;
      const modelList = Array.isArray(models[current.provider]) ? models[current.provider] : [];
      const providerOptions = providers.length === 0
        ? [h('option', { value: '', key: 'empty' }, t('noProviders'))]
        : [
            h('option', { value: '', key: 'unset' }, t('unset')),
            ...providers.map((provider) => h('option', { value: provider.id, key: provider.id }, provider.name)),
          ];
      return h('div', { className: 'mc-field' }, [
        h('label', { className: 'mc-label', htmlFor: `mc-${id}-provider` }, label),
        h('div', { className: 'mc-picker' }, [
          h('select', {
            id: `mc-${id}-provider`,
            className: 'mc-select',
            value: current.provider,
            onChange: (event) => onChange({ provider: event.target.value, model: '' }),
          }, providerOptions),
          h('select', {
            className: 'mc-select',
            value: current.model,
            disabled: current.provider === '',
            onChange: (event) => onChange({ ...current, model: event.target.value }),
            'aria-label': `${label} ${t('model')}`,
          }, [
            h('option', { value: '', key: 'unset' }, t('unset')),
            ...modelList.map((model) => h('option', { value: model.id, key: model.id }, model.name)),
          ]),
        ]),
      ]);
    }

    function formatSeconds(ms) {
      return `${(Math.max(0, Number.isFinite(ms) ? ms : 0) / 1000).toFixed(1)}s`;
    }

    function ResultCard({ t, run, onAgain }) {
      const badgeClass = run.route === 'simple'
        ? 'mc-badge mc-badgeSimple'
        : run.route === 'complex'
        ? 'mc-badge mc-badgeComplex'
        : run.route === 'plan'
        ? 'mc-badge mc-badgePlan'
        : 'mc-badge mc-badgeError';
      const routeLabel = run.route === 'simple'
        ? t('routeSimple')
        : run.route === 'complex'
        ? t('routeComplex')
        : run.route === 'plan'
        ? t('routePlan')
        : t('routeError');
      const reviewBadge = run.reviewVerdict === 'pass'
        ? h('span', { className: 'mc-reviewVerdict mc-reviewPass' }, t('reviewPassed'))
        : run.reviewVerdict === 'revise'
        ? h('span', { className: 'mc-reviewVerdict mc-reviewRevise' }, t('reviewRevised'))
        : null;
      const gateBadge = run.gateVerdict === 'pass'
        ? h('span', { className: 'mc-reviewVerdict mc-reviewPass' }, t('gatePassed'))
        : run.gateVerdict === 'escalate'
        ? h('span', { className: 'mc-reviewVerdict mc-reviewRevise' }, t('gateEscalated'))
        : null;
      // Execution tokens cover every call that produced the final answer.
      const tokens = totalTokens(run.usage) + totalTokens(run.revisionUsage) + totalTokens(run.escalatedUsage);
      const planningTokens = totalTokens(run.decisionUsage)
        + totalTokens(run.strategyUsage)
        + totalTokens(run.reviewUsage)
        + totalTokens(run.gateUsage);
      const timings = [];
      if (run.route === 'plan') {
        if (run.strategyDurationMs > 0) timings.push(`${t('strategyStage')}: ${formatSeconds(run.strategyDurationMs)}`);
      } else if (run.route === 'simple' || run.route === 'complex') {
        if (run.decisionDurationMs > 0) timings.push(`${t('decisionStage')}: ${formatSeconds(run.decisionDurationMs)}`);
      }
      if ((run.route === 'simple' || run.route === 'complex' || run.route === 'plan') && run.executionDurationMs > 0) {
        timings.push(`${t('executionStage')}: ${formatSeconds(run.executionDurationMs)}`);
      }
      if (run.reviewDurationMs > 0) timings.push(`${t('reviewStage')}: ${formatSeconds(run.reviewDurationMs)}`);
      if (run.revised && run.revisionDurationMs > 0) timings.push(`${t('revisionStage')}: ${formatSeconds(run.revisionDurationMs)}`);
      if (run.gateDurationMs > 0) timings.push(`${t('gateStage')}: ${formatSeconds(run.gateDurationMs)}`);
      if (run.escalated && run.escalatedDurationMs > 0) timings.push(`${t('escalatedStage')}: ${formatSeconds(run.escalatedDurationMs)}`);
      timings.push(`${t('totalStage')}: ${formatSeconds(run.durationMs)}`);
      return h('div', { className: 'mc-card', 'aria-live': 'polite' }, [
        h('h2', { className: 'mc-cardTitle' }, t('resultTitle')),
        h('div', { className: 'mc-resultHead' }, [
          h('span', { className: badgeClass }, routeLabel),
          reviewBadge,
          gateBadge,
          run.escalated === true && run.escalatedProvider !== '' ? h('span', { className: 'mc-resultMeta' }, `${run.escalatedProvider}/${run.escalatedModel}`) : null,
          run.decisionCached === true ? h('span', { className: 'mc-cachedNote' }, t('decisionCached')) : null,
          h('span', { className: 'mc-resultMeta' }, executorLabel(run, t)),
          h('span', { className: 'mc-resultMeta' }, `${t('duration')}: ${formatSeconds(run.durationMs)}`),
        ]),
        h('div', { className: 'mc-timings' }, timings.map((text, index) => h('span', { key: index }, text))),
        run.reason === '' ? null : h('p', { className: 'mc-reason' }, [
          h('span', { className: 'mc-reasonLabel' }, `${t('reason')}: `),
          run.reason,
        ]),
        !run.reviewFeedback ? null : h('p', { className: 'mc-reason' }, [
          h('span', { className: 'mc-reasonLabel' }, `${t('reviewFeedback')}: `),
          run.reviewFeedback,
        ]),
        !run.gateFeedback ? null : h('p', { className: 'mc-reason' }, [
          h('span', { className: 'mc-reasonLabel' }, `${t('gateFeedback')}: `),
          run.gateFeedback,
        ]),
        run.error === '' ? null : h('p', { className: 'mc-error' }, run.error),
        run.answer === '' && run.error === '' ? h('p', { className: 'mc-hint' }, t('noAnswer')) : null,
        run.answer === '' ? null : h('pre', { className: 'mc-answer' }, run.answer),
        // Truthiness guards: records written before plan mode lack the field.
        !run.strategyText ? null : h('details', { className: 'mc-details' }, [
          h('summary', { className: 'mc-detailsSummary' }, t('rawStrategy')),
          h('pre', { className: 'mc-answer' }, run.strategyText),
        ]),
        !run.reviewText ? null : h('details', { className: 'mc-details' }, [
          h('summary', { className: 'mc-detailsSummary' }, t('rawReview')),
          h('pre', { className: 'mc-answer' }, run.reviewText),
        ]),
        !run.gateText ? null : h('details', { className: 'mc-details' }, [
          h('summary', { className: 'mc-detailsSummary' }, t('rawGate')),
          h('pre', { className: 'mc-answer' }, run.gateText),
        ]),
        run.decisionText === '' ? null : h('details', { className: 'mc-details' }, [
          h('summary', { className: 'mc-detailsSummary' }, t('rawDecision')),
          h('pre', { className: 'mc-answer' }, run.decisionText),
        ]),
        h('p', { className: 'mc-hint' }, `${t('usage')}: ${tokens}${planningTokens > 0 ? ` + ${planningTokens} ${t('planningTokens')}` : ''}`),
        onAgain === undefined ? null : h('div', { className: 'mc-actions' }, h('button', {
          type: 'button',
          className: 'mc-secondaryButton',
          onClick: onAgain,
        }, t('again'))),
      ]);
    }

    function StatsRow({ t, stats }) {
      const cells = [
        ['runs', String(stats.runs), t('runs')],
        ['simple', String(stats.simple), t('simpleRuns')],
        ['complex', String(stats.complex), t('complexRuns')],
        ['plan', String(stats.plan || 0), t('planRuns')],
        ['escalated', String(stats.escalated || 0), t('escalatedRuns')],
        ['simpleShare', stats.runs > 0 ? `${Math.round(stats.simpleShare * 100)}%` : '—', t('simpleShare')],
        ['tokens', String(stats.tokens), t('tokens')],
        ['planningTokens', String(stats.decisionTokens), t('planningTokens')],
        ['avgDuration', stats.avgDurationMs > 0 ? formatSeconds(stats.avgDurationMs) : '—', t('avgDuration')],
      ];
      return h('div', { className: 'mc-stats' }, cells.map(([key, value, label]) => h('div', { className: 'mc-stat', key }, [
        h('div', { className: 'mc-statValue' }, value),
        h('div', { className: 'mc-statLabel' }, label),
      ])));
    }

    function HistoryList({ t, runs, selectedId, onSelect }) {
      return h('div', { className: 'mc-history' }, runs.map((run) => h('button', {
        type: 'button',
        className: run.id === selectedId ? 'mc-historyRow mc-historyActive' : 'mc-historyRow',
        key: run.id,
        title: run.prompt,
        onClick: () => onSelect(run.id),
      }, [
        h('span', {
          className: run.route === 'simple'
            ? 'mc-dot mc-dotSimple'
            : run.route === 'complex'
            ? 'mc-dot mc-dotComplex'
            : run.route === 'plan'
            ? 'mc-dot mc-dotPlan'
            : 'mc-dot mc-dotError',
          'aria-hidden': true,
        }),
        h('span', { className: 'mc-historyPrompt' }, run.prompt),
        h('span', { className: 'mc-historyTime' }, formatTime(run.createdAt, t)),
      ])));
    }

    function CascadePanel({ t }) {
      const [state, setState] = useState({
        loading: true,
        settings: DEFAULT_SETTINGS,
        providers: [],
        models: {},
        history: [],
        stats: null,
        llmAvailable: true,
        error: '',
      });
      const [draft, setDraft] = useState('');
      const [running, setRunning] = useState(false);
      const [notice, setNotice] = useState('');
      const [last, setLast] = useState(null);
      const [detail, setDetail] = useState(null);
      const [detailLoading, setDetailLoading] = useState(false);
      const [selectedId, setSelectedId] = useState('');
      const [clearArmed, setClearArmed] = useState(false);
      const settingsRef = useRef(state.settings);
      const runAbortRef = useRef(null);

      // Leaving the panel must not leave a paid model call running.
      useEffect(() => () => {
        if (runAbortRef.current !== null) runAbortRef.current.abort();
      }, []);

      const reload = async () => {
        try {
          const response = await fetch(`${API}/state`, { cache: 'no-store' });
          const data = await response.json();
          const nextSettings = normalizeSettings(data.settings);
          settingsRef.current = nextSettings;
          setState({
            loading: false,
            settings: nextSettings,
            providers: Array.isArray(data.providers) ? data.providers : [],
            models: data.models !== null && typeof data.models === 'object' ? data.models : {},
            history: Array.isArray(data.history) ? data.history : [],
            stats: data.stats !== null && typeof data.stats === 'object' ? data.stats : null,
            llmAvailable: data.llmAvailable !== false,
            error: '',
          });
        } catch (error) {
          setState((current) => ({ ...current, loading: false, error: errorMessage(error) }));
        }
      };

      useEffect(() => { void reload(); }, []);

      const save = async (next) => {
        setNotice('');
        try {
          const response = await fetch(`${API}/settings`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(next),
          });
          const data = await response.json();
          if (data.ok === true) {
            const saved = normalizeSettings(data.settings);
            settingsRef.current = saved;
            setState((current) => ({ ...current, settings: saved, error: '' }));
            setNotice(t('saved'));
          } else {
            setState((current) => ({ ...current, error: data.error !== undefined ? String(data.error) : 'save-failed' }));
          }
        } catch (error) {
          setState((current) => ({ ...current, error: errorMessage(error) }));
        }
      };

      /**
       * Compose every change through a ref, so two quick edits cannot each post
       * a stale whole-settings object and let the later response win.
       */
      const updateSettings = (patch) => {
        const next = { ...settingsRef.current, ...patch };
        settingsRef.current = next;
        setState((current) => ({ ...current, settings: next }));
        void save(next);
      };

      const run = async (sourcePrompt) => {
        // A rerun passes its own prompt; a manual run reads the textarea.
        // Click handlers pass a SyntheticEvent, so only accept real strings.
        const text = typeof sourcePrompt === 'string' ? sourcePrompt : draft;
        const prompt = text.trim();
        if (prompt === '' || running) return;
        if (typeof sourcePrompt === 'string') setDraft(text);
        setRunning(true);
        setNotice('');
        setDetail(null);
        setSelectedId('');
        setClearArmed(false);
        const controller = new AbortController();
        runAbortRef.current = controller;
        try {
          const response = await fetch(`${API}/run`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ prompt }),
            signal: controller.signal,
          });
          const data = await response.json();
          if (data.ok === true) {
            setLast(data.run);
            setState((current) => ({ ...current, error: '', stats: data.stats !== undefined ? data.stats : current.stats }));
            await reload();
          } else {
            setState((current) => ({ ...current, error: data.error !== undefined ? String(data.error) : 'run-failed' }));
          }
        } catch (error) {
          if (error instanceof Error && error.name === 'AbortError') {
            // The server aborts the model call on disconnect; pick up the cancelled run.
            await reload();
            return;
          }
          setState((current) => ({ ...current, error: errorMessage(error) }));
        } finally {
          if (runAbortRef.current === controller) runAbortRef.current = null;
          setRunning(false);
        }
      };

      const cancelRun = () => {
        if (runAbortRef.current !== null) runAbortRef.current.abort();
      };

      const openDetail = async (id) => {
        if (running) return;
        setDetail(null);
        setSelectedId(id);
        setDetailLoading(true);
        try {
          const response = await fetch(`${API}/run-detail?id=${encodeURIComponent(id)}`, { cache: 'no-store' });
          const data = await response.json();
          if (data.ok === true) setDetail(data.run);
          else setState((current) => ({ ...current, error: data.error !== undefined ? String(data.error) : 'detail-failed' }));
        } catch (error) {
          setState((current) => ({ ...current, error: errorMessage(error) }));
        } finally {
          setDetailLoading(false);
        }
      };

      const closeDetail = () => {
        setDetail(null);
        setSelectedId('');
      };

      const clearHistory = async () => {
        if (!clearArmed) {
          setClearArmed(true);
          return;
        }
        setClearArmed(false);
        try {
          const response = await fetch(`${API}/clear-history`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: '{}',
          });
          const data = await response.json();
          if (data.ok === true) {
            setLast(null);
            setDetail(null);
            setSelectedId('');
            await reload();
            setNotice(t('cleared'));
          } else {
            setState((current) => ({ ...current, error: data.error !== undefined ? String(data.error) : 'clear-failed' }));
          }
        } catch (error) {
          setState((current) => ({ ...current, error: errorMessage(error) }));
        }
      };

      /** Download the full run records as a JSON file for offline auditing. */
      const exportHistory = async () => {
        try {
          const response = await fetch(`${API}/export-history`, { cache: 'no-store' });
          const data = await response.json();
          if (data.ok !== true) {
            setState((current) => ({ ...current, error: data.error !== undefined ? String(data.error) : 'export-failed' }));
            return;
          }
          const stamp = new Date().toISOString().slice(0, 10);
          const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = `model-cascade-history-${stamp}.json`;
          link.click();
          URL.revokeObjectURL(url);
        } catch (error) {
          setState((current) => ({ ...current, error: errorMessage(error) }));
        }
      };

      const settings = state.settings;
      const planMode = settings.mode === 'plan';
      const route = last === null ? null : last.route;
      const planDone = planMode && route === 'plan';
      return h('div', { className: 'mc-root' }, [
        h('style', {}, CSS),
        h('div', { className: 'mc-scroll' }, [
          state.loading ? h('div', { className: 'mc-card' }, h('p', { className: 'mc-loading' }, t('loading'))) : null,
          h('div', { className: 'mc-header' }, [
            h('div', null, [
              h('h1', { className: 'mc-title' }, t('panel')),
              h('p', { className: 'mc-subtitle' }, planMode ? t('subtitlePlan') : t('subtitle')),
            ]),
            h('div', { className: 'mc-headerActions' }, [
              h('div', { className: 'mc-modeSwitch', role: 'group', 'aria-label': t('mode') }, [
                h('button', {
                  type: 'button',
                  className: planMode ? 'mc-modeButton' : 'mc-modeButton mc-modeActive',
                  'aria-pressed': !planMode,
                  onClick: () => updateSettings({ mode: 'route' }),
                }, t('modeRoute')),
                h('button', {
                  type: 'button',
                  className: planMode ? 'mc-modeButton mc-modeActive' : 'mc-modeButton',
                  'aria-pressed': planMode,
                  onClick: () => updateSettings({ mode: 'plan' }),
                }, t('modePlan')),
              ]),
              // The routing toggle only exists in route mode; in plan mode
              // both stages always run, so there is nothing to switch off.
              planMode ? null : h('button', {
                type: 'button',
                role: 'switch',
                'aria-checked': settings.enabled === true,
                className: settings.enabled === true ? 'mc-switch mc-switchOn' : 'mc-switch',
                onClick: () => updateSettings({ enabled: settings.enabled !== true }),
                title: t('toggleRouting'),
              }, h('span', { className: 'mc-switchKnob' })),
            ]),
          ]),
          h('div', { className: 'mc-card' }, [
            h('h2', { className: 'mc-cardTitle' }, planMode ? t('flowTitlePlan') : t('flowTitle')),
            planMode
              ? h(PlanFlow, { t, settings, active: planDone })
              : h(FlowDiagram, { t, route, settings }),
          ]),
          h('div', { className: 'mc-card' }, [
            h('h2', { className: 'mc-cardTitle' }, t('modelsTitle')),
            planMode ? [
              h(TargetPicker, {
                t, id: 'strategy', label: t('strategy'), value: settings.strategy, providers: state.providers, models: state.models,
                onChange: (value) => updateSettings({ strategy: value }),
                key: 'strategy',
              }),
              h(TargetPicker, {
                t, id: 'executor', label: t('executor'), value: settings.executor, providers: state.providers, models: state.models,
                onChange: (value) => updateSettings({ executor: value }),
                key: 'executor',
              }),
              h('div', { className: 'mc-switchRow', key: 'review' }, [
                h('label', { className: 'mc-switchRowLabel', htmlFor: 'mc-review-toggle' }, [
                  t('reviewToggle'),
                  h('span', { className: 'mc-switchRowHint' }, t('reviewHint')),
                ]),
                h('button', {
                  type: 'button',
                  id: 'mc-review-toggle',
                  role: 'switch',
                  'aria-checked': settings.planReview === true,
                  className: settings.planReview === true ? 'mc-switch mc-switchOn' : 'mc-switch',
                  onClick: () => updateSettings({ planReview: settings.planReview !== true }),
                }, h('span', { className: 'mc-switchKnob' })),
              ]),
              h('p', { className: 'mc-hint', key: 'planHint' }, t('configureHintPlan')),
            ] : [
              h(TargetPicker, {
                t, id: 'decision', label: t('decision'), value: settings.decision, providers: state.providers, models: state.models,
                onChange: (value) => updateSettings({ decision: value }),
                key: 'decision',
              }),
              h(TargetPicker, {
                t, id: 'complex', label: t('complex'), value: settings.complex, providers: state.providers, models: state.models,
                onChange: (value) => updateSettings({ complex: value }),
                key: 'complex',
              }),
              h(TargetPicker, {
                t, id: 'simple', label: t('simple'), value: settings.simple, providers: state.providers, models: state.models,
                onChange: (value) => updateSettings({ simple: value }),
                key: 'simple',
              }),
              h('div', { className: 'mc-switchRow', key: 'gate' }, [
                h('label', { className: 'mc-switchRowLabel', htmlFor: 'mc-gate-toggle' }, [
                  t('escalateToggle'),
                  h('span', { className: 'mc-switchRowHint' }, t('escalateHint')),
                ]),
                h('button', {
                  type: 'button',
                  id: 'mc-gate-toggle',
                  role: 'switch',
                  'aria-checked': settings.routeEscalate === true,
                  className: settings.routeEscalate === true ? 'mc-switch mc-switchOn' : 'mc-switch',
                  onClick: () => updateSettings({ routeEscalate: settings.routeEscalate !== true }),
                }, h('span', { className: 'mc-switchKnob' })),
              ]),
              h('p', { className: 'mc-hint', key: 'routeHint' }, t('configureHint')),
            ],
            state.llmAvailable ? null : h('p', { className: 'mc-error' }, t('llmUnavailable')),
          ]),
          h('div', { className: 'mc-card' }, [
            h('h2', { className: 'mc-cardTitle' }, t('runTitle')),
            h('textarea', {
              className: 'mc-textarea',
              value: draft,
              placeholder: t('promptPlaceholder'),
              maxLength: MAX_PROMPT_CHARS,
              onChange: (event) => setDraft(event.target.value),
              onKeyDown: (event) => {
                if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) run();
              },
              'aria-label': t('runTitle'),
            }),
            h('div', { className: 'mc-runRow' }, [
              h('button', {
                type: 'button',
                className: 'mc-button',
                onClick: run,
                disabled: running || draft.trim() === '',
              }, running ? t('running') : t('run')),
              running ? h('button', {
                type: 'button',
                className: 'mc-secondaryButton',
                onClick: cancelRun,
              }, t('cancel')) : null,
              running ? null : h('span', { className: 'mc-hint' }, t('runHint')),
            ]),
          ]),
          state.error === '' ? null : h('div', { className: 'mc-card', role: 'alert' }, h('p', { className: 'mc-error' }, state.error)),
          notice === '' ? null : h('div', { className: 'mc-card' }, h('p', { className: 'mc-notice' }, notice)),
          last === null ? null : h(ResultCard, { t, run: last, onAgain: running ? undefined : () => run(last.prompt) }),
          detailLoading ? h('div', { className: 'mc-card' }, h('p', { className: 'mc-loading' }, t('detailLoading'))) : null,
          detail === null ? null : h('div', { className: 'mc-card' }, [
            h('div', { className: 'mc-cardHead' }, [
              h('h2', { className: 'mc-cardTitle' }, t('detailTitle')),
              h('button', {
                type: 'button',
                className: 'mc-linkButton',
                onClick: closeDetail,
              }, t('close')),
            ]),
            h('p', { className: 'mc-promptText' }, detail.prompt),
            h(ResultCard, { t, run: detail, onAgain: running ? undefined : () => run(detail.prompt) }),
          ]),
          state.stats === null ? null : h('div', { className: 'mc-card' }, [
            h('h2', { className: 'mc-cardTitle' }, t('statsTitle')),
            h(StatsRow, { t, stats: state.stats }),
          ]),
          h('div', { className: 'mc-card' }, [
            h('div', { className: 'mc-cardHead' }, [
              h('h2', { className: 'mc-cardTitle' }, t('historyTitle')),
              state.history.length === 0 || running ? null : h('button', {
                type: 'button',
                className: 'mc-linkButton',
                onClick: exportHistory,
                style: { marginRight: '10px' },
              }, t('exportHistory')),
              state.history.length === 0 || running ? null : h('button', {
                type: 'button',
                className: clearArmed ? 'mc-linkButton mc-linkButtonArmed' : 'mc-linkButton',
                onClick: clearHistory,
                title: clearArmed ? t('clearArmed') : t('clearHistory'),
              }, clearArmed ? t('clearArmed') : t('clearHistory')),
            ]),
            state.history.length === 0
              ? h('p', { className: 'mc-empty' }, t('emptyHistory'))
              : h(HistoryList, { t, runs: state.history, selectedId, onSelect: openDetail }),
          ]),
        ]),
      ]);
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, dictionaries), 'model-cascade: dictionaries');
        const t = ctx.locale.bind(NS);
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
        }, CascadePanel));
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 32,
          locale: NS,
          label: () => t('panel'),
        }, CascadeIcon));
      },
    };
  },
});
