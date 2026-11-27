import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  Clock,
  FolderOpen,
  LayoutGrid,
  ListFilter,
  MoreVertical,
  PanelLeftClose,
  Pencil,
  Search,
  Settings,
  SlidersHorizontal,
  SquarePen,
  Trash2,
} from 'lucide-react';
import { AgyStarLogo } from '../AgyStarLogo';
import {
  useTelemetryStore,
  type NavTab,
} from '../../store/useTelemetryStore';
import { liveAcpClient } from '../../engine/LiveAcpClient';
import { ChangePathModal, NewChatModal } from './ChatModals';

interface MenuState {
  sessionId: string;
  top: number;
  left: number;
}

export function Sidebar() {
  const sidebarOpen = useTelemetryStore((s) => s.sidebarOpen);
  const toggleSidebar = useTelemetryStore((s) => s.toggleSidebar);
  const activeTab = useTelemetryStore((s) => s.activeTab);
  const setActiveTab = useTelemetryStore((s) => s.setActiveTab);
  const sessions = useTelemetryStore((s) => s.sessions);
  const activeSessionId = useTelemetryStore((s) => s.activeSessionId);
  const userDisplayName = useTelemetryStore((s) => s.userDisplayName);
  const setUserDisplayName = useTelemetryStore((s) => s.setUserDisplayName);
  const selectSession = useTelemetryStore((s) => s.selectSession);
  const renameSession = useTelemetryStore((s) => s.renameSession);
  const deleteSession = useTelemetryStore((s) => s.deleteSession);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyActiveFilter, setOnlyActiveFilter] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [changePathSessionId, setChangePathSessionId] = useState<string | null>(null);
  const [menuState, setMenuState] = useState<MenuState | null>(null);

  const menuRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!menuState) return;
    const onDocMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target)) return;
      if (triggerRef.current?.contains(target)) return;
      setMenuState(null);
    };
    const onEsc = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setMenuState(null);
    };
    const onViewportChange = () => {
      setMenuState(null);
    };
    document.addEventListener('mousedown', onDocMouseDown);
    window.addEventListener('keydown', onEsc);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      window.removeEventListener('keydown', onEsc);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [menuState]);

  const navItems: Array<{
    id: NavTab;
    label: string;
    icon: typeof SlidersHorizontal;
  }> = [
    { id: 'models', label: 'Models', icon: SlidersHorizontal },
    { id: 'plugins', label: 'Plugins & MCP', icon: LayoutGrid },
    { id: 'usage', label: 'Usage', icon: Clock },
  ];

  const visibleSessions = sessions.filter((sess) => {
    if (onlyActiveFilter && sess.agentState === 'IDLE') return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      sess.title.toLowerCase().includes(q) ||
      sess.workspacePath.toLowerCase().includes(q)
    );
  });

  const beginRename = (id: string, currentTitle: string) => {
    setMenuState(null);
    setEditingId(id);
    setDraftTitle(currentTitle);
  };

  const commitRename = () => {
    if (editingId && draftTitle.trim()) {
      renameSession(editingId, draftTitle);
    }
    setEditingId(null);
  };

  const handleRenameKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitRename();
    } else if (e.key === 'Escape') {
      setEditingId(null);
    }
  };

  const handleDelete = (id: string) => {
    setMenuState(null);
    liveAcpClient.deleteChat(id);
    deleteSession(id);
  };

  const openRowMenu = (
    e: React.MouseEvent<HTMLButtonElement>,
    sessionId: string
  ) => {
    e.stopPropagation();
    if (menuState?.sessionId === sessionId) {
      triggerRef.current = null;
      setMenuState(null);
      return;
    }
    triggerRef.current = e.currentTarget;
    const rect = e.currentTarget.getBoundingClientRect();
    const menuWidth = 212;
    const menuHeight = 132;
    const top = Math.min(
      window.innerHeight - menuHeight - 12,
      Math.max(12, rect.bottom + 4)
    );
    const left = Math.min(
      window.innerWidth - menuWidth - 12,
      Math.max(12, rect.right - menuWidth)
    );
    setMenuState({ sessionId, top, left });
  };

  const menuSession = menuState
    ? sessions.find((s) => s.id === menuState.sessionId) ?? null
    : null;

  return (
    <>
      <aside
        className={`gm-sidebar ${sidebarOpen ? '' : 'gm-sidebar--collapsed'}`}
        aria-label="Primary navigation"
      >
        <div className="gm-sidebar__inner">
          {/* Top Row: monochrome spark + agy | Search + Collapse */}
          <div className="gm-sidebar__top">
            <button
              type="button"
              className="gm-sidebar__brand"
              onClick={() => setActiveTab('chat')}
            >
              <AgyStarLogo size={18} className="gm-brand-star" />
              <span>agy</span>
            </button>

            <div className="gm-sidebar__top-actions">
              <button
                type="button"
                className={`gm-icon-btn ${searchOpen ? 'gm-icon-btn--active' : ''}`}
                onClick={() => {
                  setSearchOpen((v) => !v);
                  if (searchOpen) setSearchQuery('');
                }}
                title="Search chats"
                aria-label="Search chats"
              >
                <Search size={18} strokeWidth={1.75} />
              </button>
              <button
                type="button"
                className="gm-icon-btn"
                onClick={toggleSidebar}
                title="Collapse sidebar"
                aria-label="Collapse sidebar"
              >
                <PanelLeftClose size={18} strokeWidth={1.75} />
              </button>
            </div>
          </div>

          {searchOpen && (
            <div className="gm-sidebar__search">
              <input
                type="text"
                className="gm-sidebar__search-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter chats..."
                autoFocus
              />
            </div>
          )}

          {/* Flat Navigation Rows */}
          <nav className="gm-nav" aria-label="Workspace sections">
            <button
              type="button"
              className="gm-nav__item"
              onClick={() => setNewChatOpen(true)}
            >
              <SquarePen size={18} strokeWidth={1.75} className="gm-mono-icon" />
              <span className="gm-nav__label">New chat</span>
            </button>

            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`gm-nav__item ${active ? 'gm-nav__item--active' : ''}`}
                  onClick={() => setActiveTab(item.id)}
                >
                  <Icon size={18} strokeWidth={1.75} className="gm-mono-icon" />
                  <span className="gm-nav__label">{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Chat History Section */}
          <div className="gm-history">
            <div className="gm-history__head">
              <span className="gm-history__label">
                {onlyActiveFilter ? 'Running' : 'All'}
              </span>
              <button
                type="button"
                className={`gm-icon-btn gm-icon-btn--sm ${
                  onlyActiveFilter ? 'gm-icon-btn--active' : ''
                }`}
                onClick={() => setOnlyActiveFilter((v) => !v)}
                title="Filter running chats"
                aria-label="Filter running chats"
              >
                <ListFilter size={15} strokeWidth={1.75} />
              </button>
            </div>

            <div className="gm-history__list">
              {visibleSessions.map((sess) => {
                const active = activeTab === 'chat' && sess.id === activeSessionId;
                const isBusy = sess.agentState !== 'IDLE';
                const isEditing = editingId === sess.id;
                const isMenuOpen = menuState?.sessionId === sess.id;

                return (
                  <div
                    key={sess.id}
                    className={`gm-history__row ${
                      active ? 'gm-history__row--active' : ''
                    } ${isMenuOpen ? 'gm-history__row--menu-open' : ''}`}
                  >
                    {isEditing ? (
                      <input
                        type="text"
                        className="gm-history__rename-input"
                        value={draftTitle}
                        onChange={(e) => setDraftTitle(e.target.value)}
                        onBlur={commitRename}
                        onKeyDown={handleRenameKey}
                        autoFocus
                      />
                    ) : (
                      <button
                        type="button"
                        className="gm-history__item"
                        onClick={() => selectSession(sess.id)}
                        onDoubleClick={() => beginRename(sess.id, sess.title)}
                        title={`${sess.title} — ${sess.workspacePath}`}
                      >
                        {isBusy && (
                          <span
                            className={`gm-quiet-dot gm-quiet-dot--${sess.agentState}`}
                            title={sess.agentState}
                          />
                        )}
                        <span className="gm-history__title">{sess.title}</span>
                      </button>
                    )}

                    {!isEditing && (
                      <div className="gm-history__actions">
                        <button
                          type="button"
                          className="gm-history__act-btn"
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => openRowMenu(e, sess.id)}
                          title="Chat options"
                          aria-label="Chat options"
                          aria-expanded={isMenuOpen}
                        >
                          <MoreVertical size={15} strokeWidth={1.75} />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Pinned Bottom Footer */}
          <div className="gm-sidebar__footer">
            <div className="gm-sidebar__user" title="Click to edit your name">
              <span className="gm-sidebar__avatar">
                <AgyStarLogo size={14} />
              </span>
              <input
                type="text"
                className="gm-sidebar__name-input"
                value={userDisplayName}
                onChange={(e) => setUserDisplayName(e.target.value)}
                placeholder="Your name"
                aria-label="Your display name"
                maxLength={32}
              />
            </div>

            <button
              type="button"
              className={`gm-icon-btn ${
                activeTab === 'settings' ? 'gm-icon-btn--active' : ''
              }`}
              onClick={() => setActiveTab('settings')}
              title="Settings"
              aria-label="Settings"
            >
              <Settings size={18} strokeWidth={1.75} />
            </button>
          </div>
        </div>
      </aside>

      {/* Portalized Fixed-Position Per-Chat 3-Dots Menu (never clipped by sidebar overflow) */}
      {menuState &&
        menuSession &&
        createPortal(
          <div
            ref={menuRef}
            className="gm-chat-ctx-menu"
            role="menu"
            style={{ top: menuState.top, left: menuState.left }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              role="menuitem"
              className="gm-chat-ctx-menu__item"
              onClick={(e) => {
                e.stopPropagation();
                setMenuState(null);
                setChangePathSessionId(menuSession.id);
              }}
            >
              <FolderOpen size={14} strokeWidth={1.75} />
              <span>Change workspace path...</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="gm-chat-ctx-menu__item"
              onClick={(e) => {
                e.stopPropagation();
                beginRename(menuSession.id, menuSession.title);
              }}
            >
              <Pencil size={14} strokeWidth={1.75} />
              <span>Rename</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="gm-chat-ctx-menu__item gm-chat-ctx-menu__item--danger"
              onClick={(e) => {
                e.stopPropagation();
                handleDelete(menuSession.id);
              }}
            >
              <Trash2 size={14} strokeWidth={1.75} />
              <span>Delete</span>
            </button>
          </div>,
          document.body
        )}

      {/* Modals */}
      <NewChatModal open={newChatOpen} onClose={() => setNewChatOpen(false)} />
      <ChangePathModal
        sessionId={changePathSessionId}
        onClose={() => setChangePathSessionId(null)}
      />
    </>
  );
}
