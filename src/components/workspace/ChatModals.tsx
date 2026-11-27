import { useEffect, useState, type FormEvent } from 'react';
import { FolderOpen, X } from 'lucide-react';
import { useTelemetryStore } from '../../store/useTelemetryStore';

interface NewChatModalProps {
  open: boolean;
  onClose: () => void;
}

export function NewChatModal({ open, onClose }: NewChatModalProps) {
  const defaultWorkspacePath = useTelemetryStore((s) => s.defaultWorkspacePath);
  const recentPaths = useTelemetryStore((s) => s.recentPaths);
  const createNewSession = useTelemetryStore((s) => s.createNewSession);

  const [workspacePath, setWorkspacePath] = useState(defaultWorkspacePath);
  const [chatName, setChatName] = useState('');

  useEffect(() => {
    if (open) {
      setWorkspacePath(defaultWorkspacePath);
      setChatName('');
    }
  }, [open, defaultWorkspacePath]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    createNewSession({
      workspacePath: workspacePath.trim() || defaultWorkspacePath,
      title: chatName.trim() || undefined,
    });
    onClose();
  };

  return (
    <div
      className="gm-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="New chat workspace"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form className="gm-modal" onSubmit={handleSubmit}>
        <div className="gm-modal__head">
          <h2 className="gm-modal__title">New chat</h2>
          <button
            type="button"
            className="gm-icon-btn gm-icon-btn--sm"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>

        <p className="gm-modal__sub">
          Choose the working directory where <code>agy</code> CLI will run for this session.
        </p>

        <div className="gm-modal__field">
          <label className="gm-modal__label" htmlFor="new-chat-path">
            Workspace Path
          </label>
          <div className="gm-input-with-browse">
            <input
              id="new-chat-path"
              type="text"
              className="gm-input font-mono"
              value={workspacePath}
              onChange={(e) => setWorkspacePath(e.target.value)}
              placeholder="/workspace/project"
              autoFocus
              required
            />
            {window.electronAPI && (
              <button
                type="button"
                className="gm-neutral-btn gm-browse-btn"
                onClick={async () => {
                  const picked = await window.electronAPI?.pickFolder(workspacePath);
                  if (picked) setWorkspacePath(picked);
                }}
                title="Browse for folder"
              >
                <FolderOpen size={15} strokeWidth={1.75} />
                <span>Browse</span>
              </button>
            )}
          </div>
        </div>

        {recentPaths.length > 0 && (
          <div className="gm-modal__field">
            <span className="gm-modal__label">Recent paths</span>
            <div className="gm-modal__recents">
              {recentPaths.map((p) => (
                <button
                  key={p}
                  type="button"
                  className={`gm-path-option font-mono ${
                    p === workspacePath ? 'gm-path-option--active' : ''
                  }`}
                  onClick={() => setWorkspacePath(p)}
                >
                  <FolderOpen size={13} strokeWidth={1.75} className="gm-mono-icon" />
                  <span>{p}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="gm-modal__field">
          <label className="gm-modal__label" htmlFor="new-chat-name">
            Chat Name <span className="gm-modal__optional">(optional)</span>
          </label>
          <input
            id="new-chat-name"
            type="text"
            className="gm-input"
            value={chatName}
            onChange={(e) => setChatName(e.target.value)}
            placeholder="Defaults to folder name"
          />
        </div>

        <div className="gm-modal__actions">
          <button type="button" className="gm-neutral-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="gm-approve-btn">
            Start chat
          </button>
        </div>
      </form>
    </div>
  );
}

interface ChangePathModalProps {
  sessionId: string | null;
  onClose: () => void;
}

export function ChangePathModal({ sessionId, onClose }: ChangePathModalProps) {
  const sessions = useTelemetryStore((s) => s.sessions);
  const recentPaths = useTelemetryStore((s) => s.recentPaths);
  const setSessionWorkspacePath = useTelemetryStore(
    (s) => s.setSessionWorkspacePath
  );

  const session = sessionId
    ? sessions.find((s) => s.id === sessionId) ?? null
    : null;

  const [pathDraft, setPathDraft] = useState(session?.workspacePath ?? '');

  useEffect(() => {
    if (session) {
      setPathDraft(session.workspacePath);
    }
  }, [session?.id, session?.workspacePath]);

  useEffect(() => {
    if (!session) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [session, onClose]);

  if (!session) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (pathDraft.trim()) {
      setSessionWorkspacePath(pathDraft.trim(), session.id);
    }
    onClose();
  };

  return (
    <div
      className="gm-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Change chat workspace path"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form className="gm-modal" onSubmit={handleSubmit}>
        <div className="gm-modal__head">
          <h2 className="gm-modal__title">Change workspace path</h2>
          <button
            type="button"
            className="gm-icon-btn gm-icon-btn--sm"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>

        <p className="gm-modal__sub">
          Update the working directory for{' '}
          <span className="gm-inline-strong">{session.title}</span>. In Live mode,{' '}
          <code>agy acp</code> restarts in the new folder on the next prompt.
        </p>

        <div className="gm-modal__field">
          <label className="gm-modal__label" htmlFor="edit-chat-path">
            Workspace Path
          </label>
          <div className="gm-input-with-browse">
            <input
              id="edit-chat-path"
              type="text"
              className="gm-input font-mono"
              value={pathDraft}
              onChange={(e) => setPathDraft(e.target.value)}
              autoFocus
              required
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
                <FolderOpen size={15} strokeWidth={1.75} />
                <span>Browse</span>
              </button>
            )}
          </div>
        </div>

        {recentPaths.length > 0 && (
          <div className="gm-modal__field">
            <span className="gm-modal__label">Recent paths</span>
            <div className="gm-modal__recents">
              {recentPaths.map((p) => (
                <button
                  key={p}
                  type="button"
                  className={`gm-path-option font-mono ${
                    p === pathDraft ? 'gm-path-option--active' : ''
                  }`}
                  onClick={() => setPathDraft(p)}
                >
                  <FolderOpen size={13} strokeWidth={1.75} className="gm-mono-icon" />
                  <span>{p}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="gm-modal__actions">
          <button type="button" className="gm-neutral-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="gm-approve-btn">
            Save path
          </button>
        </div>
      </form>
    </div>
  );
}
