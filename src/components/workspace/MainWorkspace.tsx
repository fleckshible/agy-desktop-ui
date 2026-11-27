import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertCircle,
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

function formatElapsed(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${min}m ${String(rem).padStart(2, '0')}s`;
}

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

// Lifted outside render so memo(MessageItem) stays stable
const MARKDOWN_COMPONENTS: Components = {
  code({ className, children, ...props }) {
    const match = /language-(\w+)/.exec(className || '');
    const raw = String(children).replace(/\n$/, '');
    if (match || raw.includes('\n')) {
      return <CodeBlock language={match ? match[1] : 'text'} code={raw} />;
    }
    return (
      <code className="gm-inline-code font-mono" {...props}>
        {children}
      </code>
    );
  },
  a({ href, children, ...props }) {
    const url = typeof href === 'string' ? href : '';
    const isExternal = /^https?:\/\//i.test(url);
    if (isExternal) {
      return (
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="gm-md-link"
          {...props}
        >
          {children}
        </a>
      );
    }
    // Render local file references cleanly without navigating the Electron window
    return (
      <span className="gm-md-file-ref font-mono" title={url || undefined}>
        {children}
      </span>
    );
  },
};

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
                        {w.durationMs >= 1000
                          ? formatElapsed(w.durationMs)
                          : w.durationMs > 0
                            ? `${w.durationMs}ms`
                            : w.status}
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
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [showTail, setShowTail] = useState(true);

  useEffect(() => {
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const recentSteps = steps.slice(-2);
  const allWorkers = recentSteps.flatMap((st) => st.workers);
  const activeWorker = [...allWorkers].reverse().find((w) => w.status === 'running');
  const latestStep = recentSteps[recentSteps.length - 1];
  const turnStart = activeWorker?.startedAt ?? latestStep?.startedAt ?? nowMs;
  const elapsedLabel = formatElapsed(nowMs - turnStart);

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
        <span className="gm-live-progress__timer font-mono">{elapsedLabel}</span>
      </div>

      {allWorkers.length > 0 && (
        <div className="gm-live-progress__list">
          {allWorkers.slice(-6).map((w) => (
            <div key={w.id} className="gm-live-progress__item-wrap">
              <button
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
                    ? formatElapsed(nowMs - w.startedAt)
                    : w.durationMs >= 1000
                      ? formatElapsed(w.durationMs)
                      : w.durationMs > 0
                        ? `${w.durationMs}ms`
                        : w.status}
                </span>
              </button>

              {w.outputTail && (
                <div className="gm-live-progress__tail-wrap">
                  <button
                    type="button"
                    className="gm-live-progress__tail-toggle"
                    onClick={() => setShowTail((v) => !v)}
                  >
                    {showTail ? 'Hide output' : 'Show output'}
                  </button>
                  {showTail && (
                    <pre className="gm-live-progress__tail font-mono">
                      {w.outputTail}
                    </pre>
                  )}
                </div>
              )}
            </div>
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
  disableRegenerate: boolean;
  onCopy: (id: string, text: string) => void;
  onInspectDiff: () => void;
  onRegenerate: () => void;
}

const MessageItem = memo(function MessageItem({
  msg,
  showTrace,
  traceSteps,
  copied,
  disableRegenerate,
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

  if (msg.role === 'error') {
    return (
      <div className="gm-error-card" role="alert">
        <div className="gm-error-card__head">
          <AlertCircle size={15} strokeWidth={1.75} className="gm-error-card__icon" />
          <span className="gm-error-card__title">ACP Error</span>
          <span className="gm-error-card__time font-mono">{msg.timestamp}</span>
        </div>
        <pre className="gm-error-card__body font-mono">{msg.content}</pre>
      </div>
    );
  }

  return (
    <article className="gm-msg-agent">
      {showTrace && traceSteps.length > 0 && <QuietTraceRow steps={traceSteps} />}

      <div className="gm-prose">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          components={MARKDOWN_COMPONENTS}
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
          disabled={disableRegenerate}
          title={disableRegenerate ? 'Wait for current run to finish' : 'Regenerate'}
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
  const toggleMcpServer = useTelemetryStore((s) => s.toggleMcpServer);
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

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const feedScrollRef = useRef<HTMLDivElement | null>(null);
  const feedEndRef = useRef<HTMLDivElement | null>(null);
  const toolsRef = useRef<HTMLDivElement | null>(null);
  const modelRef = useRef<HTMLDivElement | null>(null);
  const pathRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const {
    id: sessionId,
    messages,
    steps,
    agentState,
    pendingApproval,
    pendingApprovals,
    selectedModel,
    plannerModel,
    executorModel,
    thinkingLevel,
    workspacePath,
  } = activeSession;

  const isRunning = agentState === 'THINKING' || agentState === 'TOOL_ACTIVE';
  const isBlocked = isRunning || agentState === 'APPROVAL_GATE';

  // Stable slice for memo(MessageItem)
  const lastTraceSteps = useMemo(
    () => (steps.length > 0 ? steps.slice(-4) : EMPTY_STEPS),
    [steps]
  );

  const handleRetryAgyCheck = async () => {
    if (!window.electronAPI || checkingAgy) return;
    setCheckingAgy(true);
    try {
      // Pass refreshEnv=true to re-read Windows Registry PATH
      const res = await window.electronAPI.checkAgyInstalled(true);
      setAgyStatus(res.installed, res.version);
    } finally {
      setCheckingAgy(false);
    }
  };

  useEffect(() => {
    setPathDraft(workspacePath);
  }, [sessionId, workspacePath]);

  // Smart auto-scroll: pause if user scrolled up or has an active text selection
  useEffect(() => {
    if (window.getSelection()?.toString()) return;
    const scroller = feedScrollRef.current;
    if (scroller) {
      const distFromBottom =
        scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
      if (distFromBottom > 90) return;
    }
    feedEndRef.current?.scrollIntoView({ behavior: 'auto' });
  }, [sessionId, messages.length, steps.length, pendingApproval?.id, agentState]);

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
    const onGlobalKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (toolsOpen || modelOpen || pathOpen) {
          setToolsOpen(false);
          setModelOpen(false);
          setPathOpen(false);
        }
      }
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onGlobalKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onGlobalKey);
    };
  }, [toolsOpen, modelOpen, pathOpen]);

  const dispatchPrompt = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || isBlocked) return;
    liveAcpClient.sendPrompt(sessionId, trimmed);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (isRunning) {
      liveAcpClient.stopChat(sessionId);
      return;
    }
    if (agentState === 'APPROVAL_GATE') return;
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
      if (!isBlocked && prompt.trim()) {
        const finalPrompt =
          attachments.length > 0
            ? `${prompt.trim()}\n\n[Attached: ${attachments.join(', ')}]`
            : prompt.trim();
        dispatchPrompt(finalPrompt);
        setPrompt('');
        setAttachments([]);
      }
    } else if (e.key === 'Escape') {
      if (toolsOpen || modelOpen || pathOpen) {
        setToolsOpen(false);
        setModelOpen(false);
        setPathOpen(false);
        return;
      }
      // Only cancel when actively running; never wipe the user's draft or kill idle processes
      if (isRunning) {
        liveAcpClient.stopChat(sessionId);
      }
    }
  };

  const handleApproval = (decision: 'approved' | 'rejected') => {
    liveAcpClient.replyPermission(sessionId, decision);
  };

  const handleAttach = async () => {
    if (window.electronAPI?.pickFiles) {
      const picked = await window.electronAPI.pickFiles(workspacePath);
      if (picked.length > 0) {
        setAttachments((prev) => {
          const merged = [...prev];
          for (const f of picked) {
            if (!merged.includes(f)) merged.push(f);
          }
          return merged;
        });
        appendSessionRunLog('SYS', `attached ${picked.length} file(s)`, sessionId);
      }
      return;
    }
    fileInputRef.current?.click();
  };

  const handleBrowserFileSelect = (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const names = Array.from(files).map((f) => f.name);
    setAttachments((prev) => {
      const merged = [...prev];
      for (const n of names) {
        if (!merged.includes(n)) merged.push(n);
      }
      return merged;
    });
    e.target.value = '';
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
    if (!sess || sess.agentState !== 'IDLE') return;
    const lastUser = [...sess.messages].reverse().find((m) => m.role === 'user');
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
      <div className="gm-feed-scroll" ref={feedScrollRef}>
        <div className="gm-feed-column">
          {/* Missing agy CLI Banner */}
          {agyInstalled === false && (
            <div className="gm-auth-banner" role="alert">
              <div className="gm-auth-banner__left">
                <Terminal size={16} strokeWidth={1.75} className="gm-mono-icon" />
                <span>
                  <code>agy</code> CLI was not found on <code>PATH</code>. Install{' '}
                  <code>agy</code> and click Retry to refresh your system PATH.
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
                traceSteps={showTrace ? lastTraceSteps : EMPTY_STEPS}
                copied={copiedMsgId === msg.id}
                disableRegenerate={isBlocked}
                onCopy={handleCopyReply}
                onInspectDiff={handleInspectDiff}
                onRegenerate={handleRegenerate}
              />
            );
          })}

          {/* Live CLI-style inline progress & background task feed while running */}
          {isRunning && (
            <LiveProgressFeed agentState={agentState} steps={steps} />
          )}

          {/* Clean Matte-Charcoal Inline Approval Gate (FIFO queue) */}
          {pendingApproval && (
            <div className="gm-approval-card" role="alertdialog" aria-label="Approval required">
              <div className="gm-approval-card__head">
                <div className="gm-approval-card__title-wrap">
                  <span className="gm-approval-dot" />
                  <span className="gm-approval-card__title">
                    {pendingApproval.title}
                  </span>
                  {pendingApprovals.length > 1 && (
                    <span className="gm-approval-queue font-mono">
                      +{pendingApprovals.length - 1} queued
                    </span>
                  )}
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
          <input
            ref={fileInputRef}
            type="file"
            multiple
            style={{ display: 'none' }}
            onChange={handleBrowserFileSelect}
          />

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
            placeholder={
              agentState === 'APPROVAL_GATE'
                ? 'Approve or reject the pending action above…'
                : 'Ask agy...'
            }
            aria-label="Ask agy"
          />

          <div className="gm-composer__toolbar">
            {/* Left: monochrome + attach and MCP icon */}
            <div className="gm-composer__left">
              <button
                type="button"
                className="gm-icon-btn"
                onClick={() => void handleAttach()}
                title="Attach workspace files"
                aria-label="Attach workspace files"
              >
                <Plus size={18} strokeWidth={1.75} />
              </button>

              <div className="gm-popover-anchor" ref={toolsRef}>
                <button
                  type="button"
                  className={`gm-icon-btn ${toolsOpen ? 'gm-icon-btn--active' : ''}`}
                  onClick={() => setToolsOpen((v) => !v)}
                  title="MCP Servers"
                  aria-label="MCP Servers"
                  aria-expanded={toolsOpen}
                >
                  <LayoutGrid size={17} strokeWidth={1.75} />
                </button>

                {toolsOpen && (
                  <div className="gm-popover gm-popover--up gm-tools-menu">
                    <div className="gm-popover__title">Extra MCP Servers</div>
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
                  </div>
                )}
              </div>
            </div>

            {/* Right: Model display selector & solid #4A72F5 Send button */}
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
                    <div className="gm-popover__title">
                      Model Preference (local label)
                    </div>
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
                disabled={
                  agentState === 'APPROVAL_GATE' || (!isRunning && !prompt.trim())
                }
                title={isRunning ? 'Cancel turn (Esc)' : 'Send (Enter)'}
                aria-label={isRunning ? 'Cancel turn' : 'Send'}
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
                {window.electronAPI && (
                  <button
                    type="button"
                    className="gm-neutral-btn gm-browse-btn"
                    onClick={async () => {
                      const picked = await window.electronAPI?.pickFolder(pathDraft);
                      if (picked) setPathDraft(picked);
                    }}
                    title="Browse for folder"
                  >
                    <FolderOpen size={14} strokeWidth={1.75} />
                  </button>
                )}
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
