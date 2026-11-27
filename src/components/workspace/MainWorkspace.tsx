import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileCode2,
  FolderOpen,
  KeyRound,
  LayoutGrid,
  Loader2,
  Plus,
  RotateCcw,
  Square,
  Terminal,
  X,
} from 'lucide-react';
import {
  EXECUTOR_MODELS,
  MODEL_CATALOG,
  PLANNER_MODELS,
  getActiveSession,
  useTelemetryStore,
  type AgentState,
  type FeedMessage,
  type StepItem,
  type ThinkingLevel,
} from '../../store/useTelemetryStore';
import { liveAcpClient } from '../../engine/LiveAcpClient';

function CodeBlock({
  language,
  code,
}: {
  language: string;
  code: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    void navigator.clipboard?.writeText(code);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  const handleDownload = () => {
    const ext = language || 'txt';
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `snippet.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="gm-codeblock">
      <div className="gm-codeblock__header">
        <span className="gm-codeblock__lang font-mono">{language || 'text'}</span>
        <div className="gm-codeblock__actions">
          <button
            type="button"
            className="gm-codeblock__btn"
            onClick={handleDownload}
            title="Download snippet"
            aria-label="Download snippet"
          >
            <Download size={14} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            className="gm-codeblock__btn"
            onClick={handleCopy}
            title="Copy code"
            aria-label="Copy code"
          >
            {copied ? (
              <Check size={14} strokeWidth={1.75} />
            ) : (
              <Copy size={14} strokeWidth={1.75} />
            )}
          </button>
        </div>
      </div>
      <pre className="gm-codeblock__pre font-mono">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function QuietTraceRow({ steps }: { steps: StepItem[] }) {
  const [expanded, setExpanded] = useState(false);
  const openInspectorTab = useTelemetryStore((s) => s.openInspectorTab);

  if (steps.length === 0) return null;

  const totalWorkers = steps.reduce((acc, s) => acc + s.workers.length, 0);
  const isRunning = steps.some((s) => s.status === 'running');
  const label =
    totalWorkers > 0
      ? `Used ${totalWorkers} tool${totalWorkers === 1 ? '' : 's'}`
      : isRunning
        ? 'Thinking…'
        : 'Show thinking';

  return (
    <div className="gm-trace">
      <button
        type="button"
        className="gm-trace__toggle"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
      >
        <span>{label}</span>
        {expanded ? (
          <ChevronDown size={14} strokeWidth={1.75} />
        ) : (
          <ChevronRight size={14} strokeWidth={1.75} />
        )}
      </button>

      {expanded && (
        <div className="gm-trace__body">
          {steps.map((step) => (
            <div key={step.id} className="gm-trace__step">
              <div className="gm-trace__step-head font-mono">
                <span>
                  {step.code} · {step.title}
                </span>
                <span>{step.status}</span>
              </div>
              {step.thoughtBuffer && (
                <p className="gm-trace__thought">{step.thoughtBuffer}</p>
              )}
              {step.workers.length > 0 && (
                <div className="gm-trace__workers">
                  {step.workers.map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      className="gm-trace__worker font-mono"
                      onClick={() => openInspectorTab('tasks')}
                    >
                      <span>{w.label}</span>
                      <span>
                        {w.durationMs > 0 ? `${w.durationMs}ms` : w.status}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function LiveProgressFeed({
  agentState,
  steps,
}: {
  agentState: AgentState;
  steps: StepItem[];
}) {
  const openInspectorTab = useTelemetryStore((s) => s.openInspectorTab);

  // Gather active and recently completed tool calls from the latest steps
  const recentSteps = steps.slice(-2);
  const allWorkers = recentSteps.flatMap((st) => st.workers);
  const activeWorker = [...allWorkers].reverse().find((w) => w.status === 'running');
  const currentLabel = activeWorker
    ? activeWorker.label
    : agentState === 'TOOL_ACTIVE'
      ? 'Running tool…'
      : 'Thinking…';

  return (
    <div className="gm-live-progress" role="status" aria-live="polite">
      <div className="gm-live-progress__head">
        <span className="gm-live-progress__dot" />
        <span className="gm-live-progress__label">{currentLabel}</span>
      </div>

      {allWorkers.length > 0 && (
        <div className="gm-live-progress__list">
          {allWorkers.slice(-6).map((w) => (
            <button
              key={w.id}
              type="button"
              className="gm-live-progress__item font-mono"
              onClick={() => openInspectorTab('tasks')}
            >
              <span className="gm-live-progress__item-left">
                {w.status === 'running' ? (
                  <Loader2 size={13} strokeWidth={1.75} className="gm-spin-icon" />
                ) : w.status === 'done' ? (
                  <Check size={13} strokeWidth={1.75} className="gm-mono-icon" />
                ) : (
                  <X size={13} strokeWidth={1.75} className="gm-live-progress__muted-icon" />
                )}
                <span className="gm-live-progress__item-name">{w.label}</span>
              </span>
              <span className="gm-live-progress__item-meta">
                {w.status === 'running'
                  ? 'running'
                  : w.durationMs > 0
                    ? `${w.durationMs}ms`
                    : w.status}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

interface MessageItemProps {
  msg: FeedMessage;
  showTrace: boolean;
  traceSteps: StepItem[];
  copied: boolean;
  onCopy: (id: string, text: string) => void;
  onInspectDiff: () => void;
  onRegenerate: () => void;
}

const MessageItem = memo(function MessageItem({
  msg,
  showTrace,
  traceSteps,
  copied,
  onCopy,
  onInspectDiff,
  onRegenerate,
}: MessageItemProps) {
  if (msg.role === 'user') {
    return (
      <div className="gm-msg-user-wrap">
        <div className="gm-msg-user">{msg.content}</div>
      </div>
    );
  }

  return (
    <article className="gm-msg-agent">
      {showTrace && traceSteps.length > 0 && <QuietTraceRow steps={traceSteps} />}

      <div className="gm-prose">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={{
            code({ className, children, ...props }) {
              const match = /language-(\w+)/.exec(className || '');
              const raw = String(children).replace(/\n$/, '');
              if (match || raw.includes('\n')) {
                return (
                  <CodeBlock language={match ? match[1] : 'text'} code={raw} />
                );
              }
              return (
                <code className="gm-inline-code font-mono" {...props}>
                  {children}
                </code>
              );
            },
          }}
        >
          {msg.content}
        </ReactMarkdown>
      </div>

      {/* Quiet Reply Action Bar */}
      <div className="gm-reply-actions">
        <button
          type="button"
          className="gm-reply-action"
          onClick={() => onCopy(msg.id, msg.content)}
          title="Copy reply"
          aria-label="Copy reply"
        >
          {copied ? (
            <Check size={15} strokeWidth={1.75} />
          ) : (
            <Copy size={15} strokeWidth={1.75} />
          )}
        </button>
        <button
          type="button"
          className="gm-reply-action"
          onClick={onInspectDiff}
          title="Inspect diff"
          aria-label="Inspect diff"
        >
          <FileCode2 size={15} strokeWidth={1.75} />
        </button>
        <button
          type="button"
          className="gm-reply-action"
          onClick={onRegenerate}
          title="Regenerate"
          aria-label="Regenerate"
        >
          <RotateCcw size={15} strokeWidth={1.75} />
        </button>
      </div>
    </article>
  );
});

const EMPTY_STEPS: StepItem[] = [];

const EFFORT_LABELS: Record<ThinkingLevel, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
};

export function MainWorkspace() {
  const activeSession = useTelemetryStore(getActiveSession);
  const authRequired = useTelemetryStore((s) => s.authRequired);
  const agyInstalled = useTelemetryStore((s) => s.agyInstalled);
  const setAgyStatus = useTelemetryStore((s) => s.setAgyStatus);
  const recentPaths = useTelemetryStore((s) => s.recentPaths);
  const mcpServers = useTelemetryStore((s) => s.mcpServers);
  const extensions = useTelemetryStore((s) => s.extensions);
  const toggleMcpServer = useTelemetryStore((s) => s.toggleMcpServer);
  const toggleExtension = useTelemetryStore((s) => s.toggleExtension);
  const setSessionModel = useTelemetryStore((s) => s.setSessionModel);
  const setSessionPlannerModel = useTelemetryStore((s) => s.setSessionPlannerModel);
  const setSessionExecutorModel = useTelemetryStore((s) => s.setSessionExecutorModel);
  const setSessionThinkingLevel = useTelemetryStore((s) => s.setSessionThinkingLevel);
  const setSessionWorkspacePath = useTelemetryStore((s) => s.setSessionWorkspacePath);
  const openInspectorTab = useTelemetryStore((s) => s.openInspectorTab);
  const appendSessionRunLog = useTelemetryStore((s) => s.appendSessionRunLog);

  const [prompt, setPrompt] = useState('');
  const [attachments, setAttachments] = useState<string[]>([]);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [pathOpen, setPathOpen] = useState(false);
  const [pathDraft, setPathDraft] = useState(activeSession.workspacePath);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [checkingAgy, setCheckingAgy] = useState(false);

  const handleRetryAgyCheck = async () => {
    if (!window.electronAPI || checkingAgy) return;
    setCheckingAgy(true);
    try {
      const res = await window.electronAPI.checkAgyInstalled();
      setAgyStatus(res.installed, res.version);
    } finally {
      setCheckingAgy(false);
    }
  };

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const feedEndRef = useRef<HTMLDivElement | null>(null);
  const toolsRef = useRef<HTMLDivElement | null>(null);
  const modelRef = useRef<HTMLDivElement | null>(null);
  const pathRef = useRef<HTMLDivElement | null>(null);

  const {
    id: sessionId,
    messages,
    steps,
    agentState,
    pendingApproval,
    selectedModel,
    plannerModel,
    executorModel,
    thinkingLevel,
    workspacePath,
  } = activeSession;

  const isRunning = agentState === 'THINKING' || agentState === 'TOOL_ACTIVE';

  useEffect(() => {
    setPathDraft(workspacePath);
  }, [sessionId, workspacePath]);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [sessionId, messages.length, steps.length, pendingApproval?.id]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [prompt]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (toolsRef.current && !toolsRef.current.contains(target)) setToolsOpen(false);
      if (modelRef.current && !modelRef.current.contains(target)) setModelOpen(false);
      if (pathRef.current && !pathRef.current.contains(target)) setPathOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const dispatchPrompt = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    liveAcpClient.sendPrompt(sessionId, trimmed);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (isRunning) {
      liveAcpClient.stopChat(sessionId);
      return;
    }
    const trimmed = prompt.trim();
    if (!trimmed) return;
    const finalPrompt =
      attachments.length > 0
        ? `${trimmed}\n\n[Attached: ${attachments.join(', ')}]`
        : trimmed;
    dispatchPrompt(finalPrompt);
    setPrompt('');
    setAttachments([]);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!isRunning && prompt.trim()) {
        const finalPrompt =
          attachments.length > 0
            ? `${prompt.trim()}\n\n[Attached: ${attachments.join(', ')}]`
            : prompt.trim();
        dispatchPrompt(finalPrompt);
        setPrompt('');
        setAttachments([]);
      }
    } else if (e.key === 'Escape') {
      setPrompt('');
      liveAcpClient.stopChat(sessionId);
    }
  };

  const handleApproval = (decision: 'approved' | 'rejected') => {
    liveAcpClient.replyPermission(sessionId, decision);
  };

  const handleAttach = () => {
    const samples = [
      'src/components/MinimalWebGLCanvas.tsx',
      'server/acp-bridge.ts',
      'src/store/useTelemetryStore.ts',
    ];
    const next = samples[attachments.length % samples.length];
    if (!attachments.includes(next)) {
      setAttachments((prev) => [...prev, next]);
      appendSessionRunLog('SYS', `attached context: ${next}`, sessionId);
    }
  };

  const handleCopyReply = useCallback((id: string, text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedMsgId(id);
    window.setTimeout(() => setCopiedMsgId(null), 1400);
  }, []);

  const handleInspectDiff = useCallback(() => {
    openInspectorTab('changes');
  }, [openInspectorTab]);

  const handleRegenerate = useCallback(() => {
    const store = useTelemetryStore.getState();
    const sess = store.sessions.find((s) => s.id === sessionId);
    const lastUser = sess ? [...sess.messages].reverse().find((m) => m.role === 'user') : undefined;
    if (lastUser?.content) {
      liveAcpClient.sendPrompt(sessionId, lastUser.content);
    }
  }, [sessionId]);

  const handlePathSave = (e: FormEvent) => {
    e.preventDefault();
    if (pathDraft.trim()) {
      setSessionWorkspacePath(pathDraft.trim(), sessionId);
      setPathOpen(false);
    }
  };

  const activeModelObj =
    MODEL_CATALOG.find((m) => m.id === selectedModel) ?? MODEL_CATALOG[0];
  const plannerShort =
    PLANNER_MODELS.find((m) => m.id === plannerModel)?.shortName ?? 'Neon';
  const executorShort =
    EXECUTOR_MODELS.find((m) => m.id === executorModel)?.shortName ?? 'Hydrogen';

  const modelButtonLabel =
    selectedModel === 'orchestrator-auto'
      ? `Orchestrator · ${plannerShort} → ${executorShort}`
      : `${activeModelObj.shortName} · ${EFFORT_LABELS[thinkingLevel]}`;

  return (
    <section className="gm-chat-view" aria-label="Chat workspace">
      <div className="gm-feed-scroll">
        <div className="gm-feed-column">
          {/* Missing agy CLI Banner */}
          {agyInstalled === false && (
            <div className="gm-auth-banner" role="alert">
              <div className="gm-auth-banner__left">
                <Terminal size={16} strokeWidth={1.75} className="gm-mono-icon" />
                <span>
                  <code>agy</code> CLI was not found on <code>PATH</code>. Install{' '}
                  <code>agy</code> and restart or retry to connect live sessions.
                </span>
              </div>
              <button
                type="button"
                className="gm-neutral-btn"
                onClick={() => void handleRetryAgyCheck()}
                disabled={checkingAgy}
              >
                {checkingAgy ? 'Checking…' : 'Retry'}
              </button>
            </div>
          )}

          {/* Missing ACP Credentials Banner */}
          {authRequired && (
            <div className="gm-auth-banner" role="alert">
              <div className="gm-auth-banner__left">
                <KeyRound size={16} strokeWidth={1.75} />
                <span>
                  Missing <code>~/.gemini/antigravity-acp/</code> credentials for live{' '}
                  <code>agy acp</code>.
                </span>
              </div>
              <button
                type="button"
                className="gm-neutral-btn"
                onClick={() => liveAcpClient.authenticate(sessionId)}
              >
                Authenticate agy
              </button>
            </div>
          )}

          {messages.map((msg, idx) => {
            const isLast = idx === messages.length - 1;
            const showTrace = isLast && !isRunning && steps.length > 0;
            return (
              <MessageItem
                key={msg.id}
                msg={msg}
                showTrace={showTrace}
                traceSteps={showTrace ? steps.slice(-4) : EMPTY_STEPS}
                copied={copiedMsgId === msg.id}
                onCopy={handleCopyReply}
                onInspectDiff={handleInspectDiff}
                onRegenerate={handleRegenerate}
              />
            );
          })}

          {/* Live CLI-style inline progress feed while actively running */}
          {isRunning && (
            <LiveProgressFeed agentState={agentState} steps={steps} />
          )}

          {/* Clean Matte-Charcoal Inline Approval Gate */}
          {pendingApproval && (
            <div className="gm-approval-card" role="alertdialog" aria-label="Approval required">
              <div className="gm-approval-card__head">
                <div className="gm-approval-card__title-wrap">
                  <span className="gm-approval-dot" />
                  <span className="gm-approval-card__title">
                    {pendingApproval.title}
                  </span>
                </div>
                <button
                  type="button"
                  className="gm-text-link"
                  onClick={() => openInspectorTab('changes')}
                >
                  Inspect diff
                </button>
              </div>

              <p className="gm-approval-card__summary">{pendingApproval.summary}</p>
              <pre className="gm-approval-card__code font-mono">
                {pendingApproval.diffPreview}
              </pre>

              <div className="gm-approval-card__actions">
                <button
                  type="button"
                  className="gm-neutral-btn"
                  onClick={() => handleApproval('rejected')}
                >
                  Reject
                </button>
                <button
                  type="button"
                  className="gm-approve-btn"
                  onClick={() => handleApproval('approved')}
                >
                  Approve
                </button>
              </div>
            </div>
          )}

          <div ref={feedEndRef} />
        </div>
      </div>

      {/* Floating Bottom Composer */}
      <div className="gm-composer-dock">
        <form className="gm-composer" onSubmit={handleSubmit}>
          {attachments.length > 0 && (
            <div className="gm-composer__attachments">
              {attachments.map((file) => (
                <span key={file} className="gm-attach-chip font-mono">
                  <FileCode2 size={12} strokeWidth={1.75} />
                  <span>{file}</span>
                  <button
                    type="button"
                    className="gm-attach-chip__rm"
                    onClick={() =>
                      setAttachments((prev) => prev.filter((f) => f !== file))
                    }
                    aria-label={`Remove ${file}`}
                  >
                    <X size={12} strokeWidth={1.75} />
                  </button>
                </span>
              ))}
            </div>
          )}

          <textarea
            ref={textareaRef}
            className="gm-composer__input"
            rows={1}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask agy..."
            aria-label="Ask agy"
          />

          <div className="gm-composer__toolbar">
            {/* Left: monochrome + attach and Tools/Plugins icon */}
            <div className="gm-composer__left">
              <button
                type="button"
                className="gm-icon-btn"
                onClick={handleAttach}
                title="Attach workspace file"
                aria-label="Attach workspace file"
              >
                <Plus size={18} strokeWidth={1.75} />
              </button>

              <div className="gm-popover-anchor" ref={toolsRef}>
                <button
                  type="button"
                  className={`gm-icon-btn ${toolsOpen ? 'gm-icon-btn--active' : ''}`}
                  onClick={() => setToolsOpen((v) => !v)}
                  title="Tools & MCP"
                  aria-label="Tools & MCP"
                  aria-expanded={toolsOpen}
                >
                  <LayoutGrid size={17} strokeWidth={1.75} />
                </button>

                {toolsOpen && (
                  <div className="gm-popover gm-popover--up gm-tools-menu">
                    <div className="gm-popover__title">MCP Servers</div>
                    {mcpServers.map((srv) => (
                      <button
                        key={srv.id}
                        type="button"
                        className="gm-tools-menu__row"
                        onClick={() => toggleMcpServer(srv.id)}
                      >
                        <span className="font-mono">{srv.name}</span>
                        <span
                          className={`gm-mini-switch ${
                            srv.enabled ? 'gm-mini-switch--on' : ''
                          }`}
                        >
                          <span className="gm-mini-switch__dot" />
                        </span>
                      </button>
                    ))}
                    <div className="gm-popover__divider" />
                    <div className="gm-popover__title">Plugins</div>
                    {extensions.slice(0, 3).map((ext) => (
                      <button
                        key={ext.id}
                        type="button"
                        className="gm-tools-menu__row"
                        onClick={() => toggleExtension(ext.id)}
                      >
                        <span>{ext.name}</span>
                        <span
                          className={`gm-mini-switch ${
                            ext.enabled ? 'gm-mini-switch--on' : ''
                          }`}
                        >
                          <span className="gm-mini-switch__dot" />
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Right: Uncolored inline Model + Effort dropdown & solid #4A72F5 Send button */}
            <div className="gm-composer__right">
              <div className="gm-popover-anchor" ref={modelRef}>
                <button
                  type="button"
                  className="gm-inline-model-btn"
                  onClick={() => setModelOpen((v) => !v)}
                  aria-expanded={modelOpen}
                >
                  <span>{modelButtonLabel}</span>
                  <ChevronDown size={14} strokeWidth={1.75} />
                </button>

                {modelOpen && (
                  <div className="gm-popover gm-popover--up gm-popover--right gm-model-menu">
                    <div className="gm-popover__title">Model</div>
                    {MODEL_CATALOG.map((m) => {
                      const active = m.id === selectedModel;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          className={`gm-model-option ${
                            active ? 'gm-model-option--selected' : ''
                          }`}
                          onClick={() => setSessionModel(m.id, sessionId)}
                        >
                          <div className="gm-model-option__top">
                            <span className="gm-model-option__name">{m.name}</span>
                            {active && <Check size={14} strokeWidth={1.75} />}
                          </div>
                          <span className="gm-model-option__desc">{m.description}</span>
                        </button>
                      );
                    })}

                    {selectedModel === 'orchestrator-auto' && (
                      <>
                        <div className="gm-popover__divider" />
                        <div className="gm-popover__title">Routing</div>
                        <div className="gm-popover-routing">
                          <label className="gm-popover-routing__row">
                            <span className="gm-popover-routing__label">Planner</span>
                            <select
                              className="gm-select-native"
                              value={plannerModel}
                              onChange={(e) =>
                                setSessionPlannerModel(e.target.value, sessionId)
                              }
                            >
                              {PLANNER_MODELS.map((pm) => (
                                <option key={pm.id} value={pm.id}>
                                  {pm.name}
                                </option>
                              ))}
                            </select>
                          </label>

                          <label className="gm-popover-routing__row">
                            <span className="gm-popover-routing__label">Executor</span>
                            <select
                              className="gm-select-native"
                              value={executorModel}
                              onChange={(e) =>
                                setSessionExecutorModel(e.target.value, sessionId)
                              }
                            >
                              {EXECUTOR_MODELS.map((em) => (
                                <option key={em.id} value={em.id}>
                                  {em.name}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                      </>
                    )}

                    <div className="gm-popover__divider" />
                    <div className="gm-popover__title">Thinking effort</div>
                    <div className="gm-effort-row">
                      {(['low', 'medium', 'high'] as ThinkingLevel[]).map((lvl) => (
                        <button
                          key={lvl}
                          type="button"
                          className={`gm-effort-btn ${
                            thinkingLevel === lvl ? 'gm-effort-btn--active' : ''
                          }`}
                          onClick={() => setSessionThinkingLevel(lvl, sessionId)}
                        >
                          {EFFORT_LABELS[lvl]}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <button
                type="submit"
                className={`gm-send-btn ${isRunning ? 'gm-send-btn--stop' : ''}`}
                disabled={!isRunning && !prompt.trim()}
                title={isRunning ? 'Stop (Esc)' : 'Send (Enter)'}
                aria-label={isRunning ? 'Stop' : 'Send'}
              >
                {isRunning ? (
                  <Square size={14} strokeWidth={1.75} />
                ) : (
                  <ArrowUp size={17} strokeWidth={2} />
                )}
              </button>
            </div>
          </div>
        </form>

        {/* Centered Muted Clickable Folder Path Caption */}
        <div className="gm-composer-caption-wrap" ref={pathRef}>
          <button
            type="button"
            className="gm-composer-caption font-mono"
            onClick={() => setPathOpen((v) => !v)}
            title="Click to change workspace folder for this chat"
          >
            {workspacePath}
          </button>

          {pathOpen && (
            <div className="gm-popover gm-popover--up gm-popover--center gm-path-menu">
              <div className="gm-popover__title">Workspace folder for this chat</div>
              <form className="gm-path-form" onSubmit={handlePathSave}>
                <input
                  type="text"
                  className="gm-input font-mono"
                  value={pathDraft}
                  onChange={(e) => setPathDraft(e.target.value)}
                  placeholder="Enter folder path..."
                />
                <button type="submit" className="gm-neutral-btn">
                  Set
                </button>
              </form>
              {recentPaths.length > 0 && (
                <div className="gm-path-recents">
                  {recentPaths.map((p) => (
                    <button
                      key={p}
                      type="button"
                      className={`gm-path-option font-mono ${
                        p === workspacePath ? 'gm-path-option--active' : ''
                      }`}
                      onClick={() => {
                        setSessionWorkspacePath(p, sessionId);
                        setPathOpen(false);
                      }}
                    >
                      <FolderOpen size={13} strokeWidth={1.75} />
                      <span>{p}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
