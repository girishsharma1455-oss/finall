'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import RichTextEditor from '@/components/docs/RichTextEditor';
import SpreadsheetEditor from '@/components/docs/SpreadsheetEditor';
import { ApiRequestError, api, getToken } from '@/lib/api';

type DocType = 'RICH_TEXT' | 'SPREADSHEET';

type Doc = {
  id: string;
  tenantId: string;
  title: string;
  type: DocType;
  content: string;
  createdAt: string;
  updatedAt: string;
};

type DocResponse = { item: Doc };

type ConflictCurrent = {
  id: string;
  title: string;
  type: DocType;
  content: string;
  createdAt: string;
  updatedAt: string;
};

type SaveResult =
  | { ok: true; item: Doc }
  | { ok: false; conflict: true; message: string; current: ConflictCurrent | null }
  | { ok: false; conflict: false; message: string };

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';
const AUTOSAVE_MS = 1500;

async function putDoc(
  id: string,
  body: { title: string; content: string; updatedAt: string }
): Promise<SaveResult> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_URL}/docs/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify(body),
  });

  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  if (res.ok) {
    return { ok: true, item: (data as DocResponse).item };
  }

  const err = (data && data.error) || {};
  const message = err.message || `Request failed (${res.status})`;
  if (res.status === 409) {
    const current = data && data.current ? (data.current as ConflictCurrent) : null;
    return { ok: false, conflict: true, message, current };
  }
  return { ok: false, conflict: false, message };
}

function fmtSavedAt(value: string | null): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
}

export default function DocEditorPage() {
  const params = useParams<{ id: string }>();
  const docId = typeof params?.id === 'string' ? params.id : Array.isArray(params?.id) ? params.id[0] : '';

  const [doc, setDoc] = useState<Doc | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [lastSavedUpdatedAt, setLastSavedUpdatedAt] = useState('');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [conflict, setConflict] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [editorKey, setEditorKey] = useState(0);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadError, setReloadError] = useState('');
  const [notFound, setNotFound] = useState(false);

  // Refs mirror state for serialized save logic / unmount / beforeunload.
  const titleRef = useRef(title);
  const contentRef = useRef(content);
  const lastSavedUpdatedAtRef = useRef(lastSavedUpdatedAt);
  const dirtyRef = useRef(dirty);
  const savingRef = useRef(false);
  const pendingRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
  const readyRef = useRef(false); // true after initial load applied; guards onChange noise
  const conflictCurrentRef = useRef<ConflictCurrent | null>(null);
  const docIdRef = useRef(docId);
  const docRef = useRef<Doc | null>(null);

  titleRef.current = title;
  contentRef.current = content;
  lastSavedUpdatedAtRef.current = lastSavedUpdatedAt;
  dirtyRef.current = dirty;
  docIdRef.current = docId;
  docRef.current = doc;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const clearDebounce = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const applyDoc = useCallback((item: Doc) => {
    // Apply loaded server state. Do not mark dirty.
    readyRef.current = false;
    setDoc(item);
    setTitle(item.title);
    setContent(item.content);
    setLastSavedUpdatedAt(item.updatedAt);
    setLastSavedAt(item.updatedAt);
    setDirty(false);
    setSaveError('');
    setConflict(null);
    conflictCurrentRef.current = null;
    titleRef.current = item.title;
    contentRef.current = item.content;
    lastSavedUpdatedAtRef.current = item.updatedAt;
    dirtyRef.current = false;
    pendingRef.current = false;
    // Force editor remount so it picks up server content (important for reload/latest).
    setEditorKey((k) => k + 1);
    // Allow editor onChange after mount settles.
    setTimeout(() => {
      if (mountedRef.current && docIdRef.current === item.id) {
        readyRef.current = true;
      }
    }, 0);
  }, []);

  const loadDoc = useCallback(async (id: string) => {
    const isInitialLoad = !docRef.current;
    setLoading(isInitialLoad);
    setLoadError('');
    setReloadError('');
    if (isInitialLoad) {
      setNotFound(false);
      readyRef.current = false;
    }
    try {
      const res = await api<DocResponse>(`/docs/${encodeURIComponent(id)}`);
      if (!mountedRef.current) return;
      applyDoc(res.item);
    } catch (err: any) {
      if (!mountedRef.current) return;
      if (err instanceof ApiRequestError && err.status === 404) {
        // Missing doc: show not-found page (safe to replace editor only when no doc).
        if (isInitialLoad) {
          setNotFound(true);
        } else {
          setReloadError('Document not found on server. Your local edits are still here.');
        }
      } else {
        const message = err?.message || 'Failed to load document';
        if (isInitialLoad) {
          setLoadError(message);
        } else {
          // Reload failed: keep current doc/content visible and do not discard local edits.
          setReloadError(message);
        }
      }
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [applyDoc]);

  useEffect(() => {
    if (!docId) {
      setLoading(false);
      setLoadError('Missing document id.');
      return;
    }
    void loadDoc(docId);
  }, [docId, loadDoc]);

  const performSave = useCallback(async (): Promise<void> => {
    if (savingRef.current) {
      pendingRef.current = true;
      return;
    }
    if (!dirtyRef.current) return;
    const id = docIdRef.current;
    const snapshotTitle = titleRef.current;
    const snapshotContent = contentRef.current;
    const snapshotUpdatedAt = lastSavedUpdatedAtRef.current;
    if (!id || !snapshotUpdatedAt) return;

    savingRef.current = true;
    if (mountedRef.current) {
      setSaving(true);
      setSaveError('');
    }

    let shouldFollowUp = false;
    try {
      const result = await putDoc(id, {
        title: snapshotTitle,
        content: snapshotContent,
        updatedAt: snapshotUpdatedAt,
      });

      if (result.ok) {
        // Always update the saved updatedAt ref so any follow-up uses the fresh base.
        lastSavedUpdatedAtRef.current = result.item.updatedAt;

        const changedSinceSnapshot =
          titleRef.current !== snapshotTitle || contentRef.current !== snapshotContent;
        const hasQueuedEdits = changedSinceSnapshot || pendingRef.current;

        if (!mountedRef.current) {
          // Component unmounted during in-flight save: no state updates, but do not drop
          // queued local edits. Send one best-effort follow-up with latest local state.
          if (hasQueuedEdits) {
            pendingRef.current = false;
            const token = getToken();
            const headers: Record<string, string> = { 'Content-Type': 'application/json' };
            if (token) headers.Authorization = `Bearer ${token}`;
            try {
              void fetch(`${API_URL}/docs/${encodeURIComponent(id)}`, {
                method: 'PUT',
                headers,
                body: JSON.stringify({
                  title: titleRef.current,
                  content: contentRef.current,
                  updatedAt: lastSavedUpdatedAtRef.current,
                }),
                keepalive: true,
              });
            } catch {
              // Best-effort only.
            }
          } else {
            dirtyRef.current = false;
            pendingRef.current = false;
          }
          return;
        }

        setLastSavedUpdatedAt(result.item.updatedAt);
        setLastSavedAt(result.item.updatedAt);
        setConflict(null);
        conflictCurrentRef.current = null;

        if (hasQueuedEdits) {
          dirtyRef.current = true;
          setDirty(true);
          shouldFollowUp = true;
        } else {
          dirtyRef.current = false;
          setDirty(false);
          pendingRef.current = false;
        }
      } else if (result.conflict) {
        pendingRef.current = false;
        if (!mountedRef.current) return;
        setConflict(result.message);
        conflictCurrentRef.current = result.current;
        // Keep local edits/dirty state. Do not auto-retry (stale base).
        dirtyRef.current = true;
        setDirty(true);
      } else {
        pendingRef.current = false;
        if (!mountedRef.current) return;
        setSaveError(result.message || 'Save failed');
        // Keep dirty. Do not loop automatically on persistent errors.
      }
    } catch (err: any) {
      pendingRef.current = false;
      if (!mountedRef.current) return;
      setSaveError(err?.message || 'Save failed');
    } finally {
      savingRef.current = false;
      if (mountedRef.current) setSaving(false);
      if (mountedRef.current && (pendingRef.current || shouldFollowUp)) {
        pendingRef.current = false;
        // Run exactly one follow-up save with latest local state.
        void performSave();
      }
    }
  }, []);

  const requestSave = useCallback(() => {
    clearDebounce();
    void performSave();
  }, [clearDebounce, performSave]);

  const scheduleAutosave = useCallback(() => {
    clearDebounce();
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void performSave();
    }, AUTOSAVE_MS);
  }, [clearDebounce, performSave]);

  useEffect(() => {
    return () => {
      clearDebounce();
    };
  }, [clearDebounce]);

  const markDirtyAndSchedule = useCallback(() => {
    if (!readyRef.current) return;
    dirtyRef.current = true;
    setDirty(true);
    setSaveError('');
    // Keep conflict banner visible until successful save or reload.
    scheduleAutosave();
  }, [scheduleAutosave]);

  const handleTitleChange = useCallback(
    (next: string) => {
      if (!readyRef.current) return;
      if (next === titleRef.current) return;
      setTitle(next);
      titleRef.current = next;
      markDirtyAndSchedule();
    },
    [markDirtyAndSchedule]
  );

  const handleContentChange = useCallback(
    (next: string) => {
      if (!readyRef.current) return;
      if (next === contentRef.current) return;
      setContent(next);
      contentRef.current = next;
      markDirtyAndSchedule();
    },
    [markDirtyAndSchedule]
  );

  // Warn on refresh/close when dirty or saving.
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current || savingRef.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, []);

  // Best-effort save on in-app navigation/unmount when safe.
  useEffect(() => {
    return () => {
      clearDebounce();
      if (!dirtyRef.current || savingRef.current) return;
      const id = docIdRef.current;
      const updatedAt = lastSavedUpdatedAtRef.current;
      if (!id || !updatedAt) return;
      const token = getToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      try {
        void fetch(`${API_URL}/docs/${encodeURIComponent(id)}`, {
          method: 'PUT',
          headers,
          body: JSON.stringify({
            title: titleRef.current,
            content: contentRef.current,
            updatedAt,
          }),
          keepalive: true,
        });
      } catch {
        // Best-effort only; beforeunload is the real guard.
      }
    };
  }, [clearDebounce]);

  // Simple in-app navigation guard for anchor clicks when there are unsaved changes.
  useEffect(() => {
    const onDocumentClick = (e: MouseEvent) => {
      if (!dirtyRef.current && !savingRef.current) return;
      if (e.defaultPrevented) return;
      if (e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.target && anchor.target !== '_self') return;
      const href = anchor.getAttribute('href');
      if (!href || href.startsWith('#')) return;
      // Allow same-page hashless? no; treat as navigation.
      const ok = window.confirm('You have unsaved changes. Leave this page?');
      if (!ok) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    document.addEventListener('click', onDocumentClick, true);
    return () => document.removeEventListener('click', onDocumentClick, true);
  }, []);

  const handleReloadLatest = useCallback(async () => {
    // Warn: discards local edits.
    if (dirtyRef.current) {
      const ok = window.confirm(
        'Reloading the latest version will discard your local edits. Continue?'
      );
      if (!ok) return;
    }
    clearDebounce();
    pendingRef.current = false;
    if (docIdRef.current) {
      await loadDoc(docIdRef.current);
    }
  }, [clearDebounce, loadDoc]);

  const handleDismissConflict = useCallback(() => {
    // Keep local edits.
    setConflict(null);
    conflictCurrentRef.current = null;
  }, []);

  const saveStatus = (() => {
    if (saving) return 'Saving…';
    if (saveError) return 'Save failed';
    if (conflict) return 'Conflict';
    if (dirty) return 'Unsaved changes';
    if (lastSavedAt) return `Saved ${fmtSavedAt(lastSavedAt)}`;
    return '';
  })();

  if (loading) {
    return (
      <div className="stack">
        <div className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">Loading document…</div>
              <div className="panel-sub">Fetching the latest version.</div>
            </div>
            <div className="page-actions">
              <Link href="/docs" className="btn btn-ghost btn-sm">Back to docs</Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="stack">
        <div className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">Document not found</div>
              <div className="panel-sub">This document may have been deleted or you may not have access.</div>
            </div>
            <div className="page-actions">
              <Link href="/docs" className="btn btn-primary btn-sm">Back to docs</Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!doc) {
    return (
      <div className="stack">
        <div className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">Could not load document</div>
              <div className="panel-sub">{loadError || 'An unexpected error occurred.'}</div>
            </div>
            <div className="page-actions">
              <button className="btn btn-primary btn-sm" onClick={() => void loadDoc(docId)}>Retry</button>
              <Link href="/docs" className="btn btn-ghost btn-sm">Back to docs</Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="stack">
      <div className="panel">
        <div className="panel-header" style={{ alignItems: 'flex-start', gap: 16 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ marginBottom: 8 }}>
              <Link href="/docs" className="btn btn-ghost btn-sm" style={{ paddingLeft: 0 }}>
                ← Back to docs
              </Link>
            </div>
            <input
              className="input"
              value={title}
              onChange={(e) => handleTitleChange(e.target.value)}
              placeholder={doc.type === 'SPREADSHEET' ? 'Untitled spreadsheet' : 'Untitled document'}
              aria-label="Document title"
              style={{ fontSize: 20, fontWeight: 700, height: 44, maxWidth: 720 }}
            />
            <div className="panel-sub" style={{ marginTop: 8, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className={`badge ${doc.type === 'SPREADSHEET' ? 'badge-green' : 'badge-blue'}`}>
                {doc.type === 'SPREADSHEET' ? 'Spreadsheet' : 'Document'}
              </span>
              <span aria-live="polite">{saveStatus}</span>
            </div>
          </div>
          <div className="page-actions" style={{ paddingTop: 8 }}>
            <button
              className="btn btn-primary"
              onClick={requestSave}
              disabled={saving || (!dirty && !saveError)}
              title={saving ? 'Save in progress' : 'Save document'}
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>

        {conflict && (
          <div
            className="error-banner"
            style={{
              margin: '16px 20px 0',
              display: 'flex',
              gap: 12,
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
            }}
            role="alert"
          >
            <div style={{ flex: 1, minWidth: 240 }}>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>This document changed elsewhere</div>
              <div>{conflict}</div>
              <div style={{ marginTop: 6, fontSize: 12, color: '#7f1d1d' }}>
                Your local edits are still here. Reloading latest will discard your local edits.
              </div>
            </div>
            <div className="page-actions">
              <button className="btn btn-sm" onClick={() => void handleReloadLatest()}>
                Reload latest
              </button>
              <button className="btn btn-ghost btn-sm" onClick={handleDismissConflict}>
                Dismiss
              </button>
            </div>
          </div>
        )}

        {saveError && !conflict && (
          <div className="error-banner" style={{ margin: '16px 20px 0' }} role="alert">
            <div style={{ fontWeight: 600, marginBottom: 4 }}>Save failed</div>
            <div>{saveError}</div>
            <div style={{ marginTop: 6, fontSize: 12, color: '#7f1d1d' }}>
              Your edits are still here. Try saving again.
            </div>
          </div>
        )}

        {reloadError && (
          <div className="error-banner" style={{ margin: '16px 20px 0' }} role="alert">
            <div style={{ fontWeight: 600, marginBottom: 4 }}>Could not reload latest version</div>
            <div>{reloadError}</div>
            <div style={{ marginTop: 6, fontSize: 12, color: '#7f1d1d' }}>
              Your local edits are still here.
            </div>
          </div>
        )}

        <div style={{ padding: 20 }}>
          {doc.type === 'RICH_TEXT' ? (
            <RichTextEditor key={`${doc.id}:${editorKey}`} content={content} onChange={handleContentChange} />
          ) : (
            <SpreadsheetEditor key={`${doc.id}:${editorKey}`} content={content} onChange={handleContentChange} />
          )}
        </div>
      </div>
    </div>
  );
}
