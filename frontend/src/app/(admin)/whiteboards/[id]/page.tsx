'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { Badge, ConfirmDialog, DetailSkeleton, ErrorBanner, Modal } from '@/components/ui';
import {
  FILL_COLORS,
  STROKE_COLORS,
  type WhiteboardDetailResponse,
  type WhiteboardNodeItem,
  type WhiteboardNodeStyle,
  type WhiteboardNodeType,
} from '@/lib/whiteboards';
import { recognizeShape, recognizeStrokesAsChar } from '@/lib/shapeRecognizer';
import {
  SHAPE_CATALOG,
  SHAPE_CATEGORIES,
  ShapeIcon,
  renderShapeSvgContent,
  type ShapeCategory,
  type ShapeKind,
} from '@/lib/shapes';

type Tool =
  | 'select'
  | 'hand'
  | 'shape'
  | 'diamond'
  | 'ellipse'
  | 'connector'
  | 'line'
  | 'draw'
  | 'text'
  | 'sticky'
  | 'frame'
  | 'eraser'
  | 'laser'
  | 'bucket'
  | 'lasso';

type ResizeCorner = 'nw' | 'ne' | 'sw' | 'se';

function makeLocalId() {
  return `wn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function pointsToSmoothPath(points: { x: number; y: number }[], ox = 0, oy = 0): string {
  if (!points || points.length === 0) return '';
  if (points.length === 1) {
    const p = points[0];
    return `M ${p.x + ox} ${p.y + oy} L ${p.x + ox + 0.5} ${p.y + oy + 0.5}`;
  }
  let d = `M ${points[0].x + ox} ${points[0].y + oy}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const xc = (points[i].x + points[i + 1].x) / 2 + ox;
    const yc = (points[i].y + points[i + 1].y) / 2 + oy;
    d += ` Q ${points[i].x + ox} ${points[i].y + oy}, ${xc} ${yc}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x + ox} ${last.y + oy}`;
  return d;
}

function dashForStyle(style?: 'solid' | 'dashed' | 'dotted'): string | undefined {
  if (style === 'dashed') return '10 6';
  if (style === 'dotted') return '3 6';
  return undefined;
}

function borderDashForCss(style?: 'solid' | 'dashed' | 'dotted'): string {
  if (style === 'dashed') return 'dashed';
  if (style === 'dotted') return 'dotted';
  return 'solid';
}

const TOOL_BUTTONS: { id: Tool; key: string; label: string; icon: React.ReactNode }[] = [
  {
    id: 'select',
    key: 'V',
    label: 'Select',
    icon: <path d="M5 3l14 9-7 1-3 7-4-17z" />,
  },
  {
    id: 'hand',
    key: 'H',
    label: 'Hand / Pan',
    icon: <path d="M18 11V6a2 2 0 10-4 0v4M14 10V4a2 2 0 10-4 0v6M10 10.5V6a2 2 0 10-4 0v8l-1.5-1.5a2 2 0 10-2.8 2.8l4.3 4.3A5 5 0 009.5 21H14a6 6 0 006-6v-4a2 2 0 10-4 0" />,
  },
  {
    id: 'shape',
    key: 'R',
    label: 'Rectangle',
    icon: <rect x="4" y="5" width="16" height="14" rx="2" />,
  },
  {
    id: 'diamond',
    key: 'D',
    label: 'Diamond',
    icon: <path d="M12 3l9 9-9 9-9-9 9-9z" />,
  },
  {
    id: 'ellipse',
    key: 'O',
    label: 'Ellipse',
    icon: <ellipse cx="12" cy="12" rx="9" ry="7" />,
  },
  {
    id: 'connector',
    key: 'A',
    label: 'Arrow',
    icon: <><path d="M5 19L19 5" /><path d="M11 5h8v8" /></>,
  },
  {
    id: 'line',
    key: 'L',
    label: 'Line',
    icon: <path d="M5 19L19 5" />,
  },
  {
    id: 'draw',
    key: 'P',
    label: 'Pen',
    icon: <><path d="M12 19l7-7 3 3-7 7-3-3z" /><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z" /></>,
  },
  {
    id: 'text',
    key: 'T',
    label: 'Text',
    icon: <><path d="M5 6h14" /><path d="M12 6v13" /></>,
  },
  {
    id: 'sticky',
    key: 'N',
    label: 'Sticky Note',
    icon: <><path d="M5 4h14v11l-5 5H5V4z" /><path d="M14 20v-5h5" /></>,
  },
  {
    id: 'frame',
    key: 'F',
    label: 'Frame',
    icon: <><path d="M4 9h16M4 15h16M9 4v16M15 4v16" /></>,
  },
  {
    id: 'eraser',
    key: 'E',
    label: 'Eraser',
    icon: <><path d="M20 20H7L3 16c-.6-.6-.6-1.5 0-2.1L13.1 3.8c.6-.6 1.5-.6 2.1 0l5 5c.6.6.6 1.5 0 2.1L12 19" /><path d="M7 12l5 5" /></>,
  },
];

export default function ExcalidrawWhiteboardPage() {
  const params = useParams<{ id: string }>();
  const boardId = params?.id;

  const [data, setData] = useState<WhiteboardDetailResponse | null>(null);
  const [nodes, setNodes] = useState<WhiteboardNodeItem[]>([]);
  const [boardTitle, setBoardTitle] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  // History stacks for Undo / Redo
  const [history, setHistory] = useState<WhiteboardNodeItem[][]>([]);
  const [future, setFuture] = useState<WhiteboardNodeItem[][]>([]);

  // Tooling & Style state
  const [tool, setTool] = useState<Tool>('select');
  const [toolLocked, setToolLocked] = useState(false);
  const [sketchy, setSketchy] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [autoShape, setAutoShape] = useState(true);
  const [autoText, setAutoText] = useState(false);
  const [clearConfirm, setClearConfirm] = useState(false);
  const [lastRawStroke, setLastRawStroke] = useState<{ replacedId: string; rawNode: WhiteboardNodeItem } | null>(null);
  const [defaultStroke, setDefaultStroke] = useState('#f8fafc');
  const [defaultFill, setDefaultFill] = useState('transparent');
  const [defaultStrokeWidth, setDefaultStrokeWidth] = useState(2);
  const [defaultStrokeStyle, setDefaultStrokeStyle] = useState<'solid' | 'dashed' | 'dotted'>('solid');
  const [defaultEdgeStyle, setDefaultEdgeStyle] = useState<'sharp' | 'rounded'>('rounded');
  const [defaultOpacity, setDefaultOpacity] = useState(1);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [connectFromId, setConnectFromId] = useState<string | null>(null);

  // More tools menu, Bottom-left Shapes drawer & Generator modals
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [shapesOpen, setShapesOpen] = useState(false);
  const [shapeCategory, setShapeCategory] = useState<ShapeCategory>('basic');
  const [shapeSearch, setShapeSearch] = useState('');
  const [embedModalOpen, setEmbedModalOpen] = useState(false);
  const [embedUrl, setEmbedUrl] = useState('');
  const [embedTitle, setEmbedTitle] = useState('');
  const [textDiagOpen, setTextDiagOpen] = useState(false);
  const [textDiagInput, setTextDiagInput] = useState('User signs up -> Verify email -> Create workspace -> Invite team');
  const [mermaidOpen, setMermaidOpen] = useState(false);
  const [mermaidInput, setMermaidInput] = useState('flowchart LR\n  A[Start] --> B{Valid?}\n  B --> C[Save to DB]\n  B --> D[Show Error]');
  const [codeModalOpen, setCodeModalOpen] = useState(false);
  const [generatedCode, setGeneratedCode] = useState('');
  const [laserTrail, setLaserTrail] = useState<{ x: number; y: number; t: number }[]>([]);
  const [lassoPts, setLassoPts] = useState<{ x: number; y: number }[] | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 100, y: 80 });
  const [spaceDown, setSpaceDown] = useState(false);

  // Live drag-to-draw previews
  const [activeStroke, setActiveStroke] = useState<{ x: number; y: number }[] | null>(null);
  const [draftBox, setDraftBox] = useState<{
    type: Tool;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);

  // Convert to Task modal
  const [convertOpen, setConvertOpen] = useState(false);
  const [convProjectId, setConvProjectId] = useState('');
  const [convStatus, setConvStatus] = useState<'backlog' | 'todo' | 'in_progress' | 'review' | 'done'>('todo');
  const [convPriority, setConvPriority] = useState<'low' | 'medium' | 'high' | 'urgent'>('medium');
  const [convAssignee, setConvAssignee] = useState('');
  const [convDue, setConvDue] = useState('');
  const [converting, setConverting] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const nodesRef = useRef<WhiteboardNodeItem[]>(nodes);
  const historyRef = useRef<WhiteboardNodeItem[][]>(history);
  const futureRef = useRef<WhiteboardNodeItem[][]>(future);
  const pendingTextStrokesRef = useRef<{ ids: string[]; strokes: { x: number; y: number }[][] }>({ ids: [], strokes: [] });
  const textFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  nodesRef.current = nodes;
  historyRef.current = history;
  futureRef.current = future;

  useEffect(() => {
    return () => {
      if (textFlushTimerRef.current) clearTimeout(textFlushTimerRef.current);
    };
  }, []);

  const dragRef = useRef<{
    kind: 'pan' | 'node' | 'draw' | 'create' | 'resize' | 'erase' | 'lasso' | 'laser';
    startX: number;
    startY: number;
    worldStartX: number;
    worldStartY: number;
    origPanX: number;
    origPanY: number;
    nodeId?: string;
    corner?: ResizeCorner;
    childIds?: string[];
    origPositions?: Record<string, { x: number; y: number; w: number; h: number }>;
    points?: { x: number; y: number }[];
    snapshotTaken?: boolean;
  } | null>(null);

  // Fade laser trail automatically
  useEffect(() => {
    if (laserTrail.length === 0) return;
    const id = window.setInterval(() => {
      const cutoff = Date.now() - 650;
      setLaserTrail((prev) => prev.filter((p) => p.t >= cutoff));
    }, 60);
    return () => window.clearInterval(id);
  }, [laserTrail.length > 0]);

  const pushHistory = useCallback((prev: WhiteboardNodeItem[]) => {
    const nextHist = [...historyRef.current.slice(-40), prev];
    historyRef.current = nextHist;
    futureRef.current = [];
    setHistory(nextHist);
    setFuture([]);
  }, []);

  const undo = useCallback(() => {
    const h = historyRef.current;
    if (h.length === 0) return;
    const prev = h[h.length - 1];
    const nextHist = h.slice(0, -1);
    const nextFuture = [nodesRef.current, ...futureRef.current.slice(0, 40)];
    historyRef.current = nextHist;
    futureRef.current = nextFuture;
    setHistory(nextHist);
    setFuture(nextFuture);
    setNodes(prev);
    setDirty(true);
  }, []);

  const redo = useCallback(() => {
    const f = futureRef.current;
    if (f.length === 0) return;
    const next = f[0];
    const nextFuture = f.slice(1);
    const nextHist = [...historyRef.current.slice(-40), nodesRef.current];
    historyRef.current = nextHist;
    futureRef.current = nextFuture;
    setHistory(nextHist);
    setFuture(nextFuture);
    setNodes(next);
    setDirty(true);
  }, []);

  const keepRawStroke = useCallback(() => {
    if (!lastRawStroke) return;
    pushHistory(nodesRef.current);
    setNodes((prev) => [
      ...prev.filter((n) => n.id !== lastRawStroke.replacedId),
      lastRawStroke.rawNode,
    ]);
    setLastRawStroke(null);
    setNotice('');
    setDirty(true);
  }, [lastRawStroke, pushHistory]);

  const clearBoard = useCallback(() => {
    if (nodesRef.current.length === 0) {
      setClearConfirm(false);
      return;
    }
    pushHistory(nodesRef.current);
    setNodes([]);
    setSelectedId(null);
    setEditingId(null);
    setClearConfirm(false);
    setDirty(true);
    setNotice('Board cleared. Press Ctrl+Z to undo.');
  }, [pushHistory]);

  const fitView = useCallback(() => {
    const current = nodesRef.current.filter((n) => n.type !== 'connector');
    const rect = stageRef.current?.getBoundingClientRect();
    if (current.length === 0 || !rect) {
      setZoom(1);
      setPan({ x: 100, y: 80 });
      return;
    }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of current) {
      if (n.x < minX) minX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.x + n.w > maxX) maxX = n.x + n.w;
      if (n.y + n.h > maxY) maxY = n.y + n.h;
    }
    const pad = 80;
    const bw = Math.max(100, maxX - minX + pad * 2);
    const bh = Math.max(100, maxY - minY + pad * 2);
    const nextZoom = Math.max(0.25, Math.min(2, Math.min(rect.width / bw, rect.height / bh)));
    setZoom(Number(nextZoom.toFixed(2)));
    setPan({
      x: Math.round((rect.width - (maxX - minX) * nextZoom) / 2 - minX * nextZoom),
      y: Math.round((rect.height - (maxY - minY) * nextZoom) / 2 - minY * nextZoom),
    });
  }, []);

  const load = useCallback(async () => {
    if (!boardId) return;
    setLoading(true);
    setError('');
    try {
      const res = await api<WhiteboardDetailResponse>(`/whiteboards/${boardId}`);
      setData(res);
      setNodes(res.nodes || []);
      setBoardTitle(res.board.title);
      if (res.projects?.length && !convProjectId) setConvProjectId(res.projects[0].id);
      setDirty(false);
    } catch (err: any) {
      setError(err?.message || 'Failed to load whiteboard');
    } finally {
      setLoading(false);
    }
  }, [boardId, convProjectId]);

  useEffect(() => {
    void load();
  }, [load]);

  const saveBoard = useCallback(async () => {
    if (!boardId) return;
    setSaving(true);
    setError('');
    try {
      await api(`/whiteboards/${boardId}/state`, {
        method: 'PUT',
        body: {
          title: boardTitle.trim() || 'Untitled board',
          nodes: nodes.map((n) => ({
            id: n.id,
            type: n.type,
            frameId: n.frameId,
            x: n.x,
            y: n.y,
            w: Math.max(20, n.w),
            h: Math.max(20, n.h),
            zIndex: n.zIndex,
            rotation: n.rotation,
            content: n.content,
            style: n.style,
            connector: n.connector,
            linkedEntityType: n.linkedEntityType,
            linkedEntityId: n.linkedEntityId,
            syncMode: n.syncMode,
          })),
        },
      });
      setDirty(false);
    } catch (err: any) {
      setError(err?.message || 'Failed to save whiteboard');
    } finally {
      setSaving(false);
    }
  }, [boardId, boardTitle, nodes]);

  // Keyboard shortcuts (Excalidraw parity)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.tagName === 'SELECT';
      if (e.code === 'Space' && !inInput) {
        setSpaceDown(true);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !inInput) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void saveBoard();
        return;
      }
      if (inInput) return;
      const k = e.key.toLowerCase();
      if (e.shiftKey && k === 'x') {
        e.preventDefault();
        setAutoShape((v) => !v);
        setAutoText(false);
        setTool('draw');
        setNotice('Draw to shape toggled — sketch loops, triangles, polygons, or stars with Pen.');
        return;
      }
      if (k === 'v') setTool('select');
      else if (k === 'h') setTool('hand');
      else if (k === 'r') setTool('shape');
      else if (k === 'd') setTool('diamond');
      else if (k === 'o') setTool('ellipse');
      else if (k === 'a') setTool('connector');
      else if (k === 'l') setTool('line');
      else if (k === 'p') setTool('draw');
      else if (k === 't') setTool('text');
      else if (k === 'n') setTool('sticky');
      else if (k === 'f') setTool('frame');
      else if (k === 'e') setTool('eraser');
      else if (k === 'k') setTool('laser');
      else if (k === 'b') setTool('bucket');
      else if (k === '9') imageInputRef.current?.click();
      else if (e.key === 'Escape') {
        setSelectedId(null);
        setSelectedIds([]);
        setConnectFromId(null);
        setEditingId(null);
        setMoreMenuOpen(false);
        setShapesOpen(false);
        setTool('select');
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && (selectedId || selectedIds.length > 0)) {
        if (selectedIds.length > 1) {
          const drop = new Set(selectedIds);
          pushHistory(nodesRef.current);
          setNodes((prev) => prev.filter((n) => !drop.has(n.id) && !drop.has(n.connector?.fromNodeId || '') && !drop.has(n.connector?.toNodeId || '')));
          setSelectedIds([]);
          setSelectedId(null);
          setDirty(true);
        } else {
          setDeleteConfirm(true);
        }
      } else if (e.shiftKey && e.key === '1') {
        setZoom(1);
        setPan({ x: 100, y: 80 });
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpaceDown(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [selectedId, undo, redo, saveBoard]);

  const toWorld = (clientX: number, clientY: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    const lx = clientX - (rect?.left ?? 0);
    const ly = clientY - (rect?.top ?? 0);
    return { x: (lx - pan.x) / zoom, y: (ly - pan.y) / zoom };
  };

  function finishToolMaybeReset() {
    if (!toolLocked && tool !== 'draw' && tool !== 'eraser' && tool !== 'hand') {
      setTool('select');
    }
  }

  function handleCanvasPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button === 1 || tool === 'hand' || spaceDown) {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      dragRef.current = {
        kind: 'pan',
        startX: e.clientX,
        startY: e.clientY,
        worldStartX: 0,
        worldStartY: 0,
        origPanX: pan.x,
        origPanY: pan.y,
      };
      return;
    }

    const w = toWorld(e.clientX, e.clientY);

    if (tool === 'laser') {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      dragRef.current = { kind: 'laser', startX: e.clientX, startY: e.clientY, worldStartX: w.x, worldStartY: w.y, origPanX: pan.x, origPanY: pan.y };
      setLaserTrail((prev) => [...prev, { x: w.x, y: w.y, t: Date.now() }]);
      return;
    }

    if (tool === 'lasso') {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      const pts = [{ x: Math.round(w.x), y: Math.round(w.y) }];
      dragRef.current = { kind: 'lasso', startX: e.clientX, startY: e.clientY, worldStartX: w.x, worldStartY: w.y, origPanX: pan.x, origPanY: pan.y, points: pts };
      setLassoPts(pts);
      return;
    }

    if (tool === 'draw') {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      const pts = [{ x: Math.round(w.x), y: Math.round(w.y) }];
      dragRef.current = {
        kind: 'draw',
        startX: e.clientX,
        startY: e.clientY,
        worldStartX: w.x,
        worldStartY: w.y,
        origPanX: pan.x,
        origPanY: pan.y,
        points: pts,
      };
      setActiveStroke(pts);
      setSelectedId(null);
      return;
    }

    if (tool === 'eraser') {
      dragRef.current = {
        kind: 'erase',
        startX: e.clientX,
        startY: e.clientY,
        worldStartX: w.x,
        worldStartY: w.y,
        origPanX: pan.x,
        origPanY: pan.y,
      };
      return;
    }

    if (tool === 'shape' || tool === 'diamond' || tool === 'ellipse' || tool === 'frame' || tool === 'line' || tool === 'connector') {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      dragRef.current = {
        kind: 'create',
        startX: e.clientX,
        startY: e.clientY,
        worldStartX: w.x,
        worldStartY: w.y,
        origPanX: pan.x,
        origPanY: pan.y,
      };
      setDraftBox({ type: tool, x1: w.x, y1: w.y, x2: w.x, y2: w.y });
      setSelectedId(null);
      return;
    }

    if ((tool === 'sticky' || tool === 'text') && boardId) {
      const isSticky = tool === 'sticky';
      const newNode: WhiteboardNodeItem = {
        id: makeLocalId(),
        boardId,
        type: tool,
        frameId: null,
        x: Math.round(w.x - (isSticky ? 105 : 80)),
        y: Math.round(w.y - (isSticky ? 70 : 22)),
        w: isSticky ? 210 : 200,
        h: isSticky ? 140 : 48,
        zIndex: isSticky ? 2 : 4,
        rotation: 0,
        content: { text: '' },
        style: isSticky
          ? { fill: '#1e1b4b', stroke: '#8b5cf6', strokeWidth: 1.5, edgeStyle: 'rounded', opacity: 1 }
          : { fill: 'transparent', stroke: defaultStroke, strokeWidth: 1.5, opacity: 1 },
        connector: null,
        linkedEntityType: null,
        linkedEntityId: null,
        syncMode: 'live',
        linkedTask: null,
      };
      pushHistory(nodes);
      setNodes((prev) => [...prev, newNode]);
      setSelectedId(newNode.id);
      setEditingId(newNode.id);
      setDirty(true);
      finishToolMaybeReset();
      return;
    }

    if (e.target === stageRef.current || (e.target as HTMLElement).dataset.canvasBg) {
      setSelectedId(null);
      setEditingId(null);
      setConnectFromId(null);
    }
  }

  function handleNodePointerDown(e: React.PointerEvent, node: WhiteboardNodeItem) {
    if (
      spaceDown ||
      tool === 'draw' ||
      tool === 'hand' ||
      tool === 'laser' ||
      tool === 'lasso' ||
      tool === 'shape' ||
      tool === 'diamond' ||
      tool === 'ellipse' ||
      tool === 'line' ||
      tool === 'text' ||
      tool === 'sticky' ||
      tool === 'frame'
    ) {
      return;
    }
    e.stopPropagation();

    if (tool === 'bucket') {
      pushHistory(nodes);
      const fillVal = defaultFill === 'transparent' ? 'rgba(139,92,246,0.22)' : defaultFill;
      setNodes((prev) => prev.map((n) => (n.id === node.id ? { ...n, style: { ...n.style, fill: fillVal } } : n)));
      setSelectedId(node.id);
      setDirty(true);
      setNotice('Filled shape with active background color.');
      return;
    }

    if (tool === 'eraser') {
      pushHistory(nodes);
      setNodes((prev) =>
        prev.filter(
          (n) =>
            n.id !== node.id &&
            n.connector?.fromNodeId !== node.id &&
            n.connector?.toNodeId !== node.id
        )
      );
      setDirty(true);
      return;
    }

    if (tool === 'connector') {
      if (!connectFromId) {
        setConnectFromId(node.id);
        setNotice(`Click another shape to connect an arrow.`);
      } else if (connectFromId !== node.id && boardId) {
        pushHistory(nodes);
        const edge: WhiteboardNodeItem = {
          id: makeLocalId(),
          boardId,
          type: 'connector',
          frameId: null,
          x: node.x,
          y: node.y,
          w: 100,
          h: 20,
          zIndex: 1,
          rotation: 0,
          content: { text: '' },
          style: { stroke: defaultStroke, strokeWidth: defaultStrokeWidth, strokeStyle: defaultStrokeStyle },
          connector: { fromNodeId: connectFromId, toNodeId: node.id },
          linkedEntityType: null,
          linkedEntityId: null,
          syncMode: 'live',
          linkedTask: null,
        };
        setNodes((prev) => [...prev, edge]);
        setDirty(true);
        setConnectFromId(null);
        setNotice('');
        finishToolMaybeReset();
      }
      return;
    }

    setSelectedId(node.id);
    if (editingId === node.id) return;

    const childIds = node.type === 'frame' ? nodes.filter((c) => c.frameId === node.id).map((c) => c.id) : [];
    const origPositions: Record<string, { x: number; y: number; w: number; h: number }> = {
      [node.id]: { x: node.x, y: node.y, w: node.w, h: node.h },
    };
    for (const cid of childIds) {
      const c = nodes.find((x) => x.id === cid);
      if (c) origPositions[cid] = { x: c.x, y: c.y, w: c.w, h: c.h };
    }

    dragRef.current = {
      kind: 'node',
      startX: e.clientX,
      startY: e.clientY,
      worldStartX: 0,
      worldStartY: 0,
      origPanX: pan.x,
      origPanY: pan.y,
      nodeId: node.id,
      childIds,
      origPositions,
      snapshotTaken: false,
    };
  }

  function handleResizePointerDown(e: React.PointerEvent, node: WhiteboardNodeItem, corner: ResizeCorner) {
    e.stopPropagation();
    pushHistory(nodes);
    dragRef.current = {
      kind: 'resize',
      startX: e.clientX,
      startY: e.clientY,
      worldStartX: 0,
      worldStartY: 0,
      origPanX: pan.x,
      origPanY: pan.y,
      nodeId: node.id,
      corner,
      origPositions: { [node.id]: { x: node.x, y: node.y, w: node.w, h: node.h } },
    };
  }

  function handlePointerMove(e: React.PointerEvent) {
    const d = dragRef.current;
    if (!d) return;

    if (d.kind === 'pan') {
      setPan({ x: d.origPanX + (e.clientX - d.startX), y: d.origPanY + (e.clientY - d.startY) });
      return;
    }

    if (d.kind === 'laser') {
      const w = toWorld(e.clientX, e.clientY);
      setLaserTrail((prev) => [...prev.slice(-40), { x: w.x, y: w.y, t: Date.now() }]);
      return;
    }

    if (d.kind === 'lasso' && d.points) {
      const w = toWorld(e.clientX, e.clientY);
      const pt = { x: Math.round(w.x), y: Math.round(w.y) };
      const last = d.points[d.points.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 4) {
        d.points.push(pt);
        setLassoPts([...d.points]);
      }
      return;
    }

    if (d.kind === 'draw' && d.points) {
      const w = toWorld(e.clientX, e.clientY);
      const pt = { x: Math.round(w.x), y: Math.round(w.y) };
      const last = d.points[d.points.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 2.5) {
        d.points.push(pt);
        setActiveStroke([...d.points]);
      }
      return;
    }

    if (d.kind === 'create') {
      const w = toWorld(e.clientX, e.clientY);
      setDraftBox((prev) => (prev ? { ...prev, x2: w.x, y2: w.y } : null));
      return;
    }

    if (d.kind === 'node' && d.nodeId && d.origPositions) {
      const dx = (e.clientX - d.startX) / zoom;
      const dy = (e.clientY - d.startY) / zoom;
      if (!d.snapshotTaken && (Math.abs(dx) > 2 || Math.abs(dy) > 2)) {
        pushHistory(nodes);
        d.snapshotTaken = true;
      }
      const ids = new Set([d.nodeId, ...(d.childIds || [])]);
      setNodes((prev) =>
        prev.map((n) => {
          if (!ids.has(n.id)) return n;
          const orig = d.origPositions![n.id];
          if (!orig) return n;
          return { ...n, x: Math.round(orig.x + dx), y: Math.round(orig.y + dy) };
        })
      );
      setDirty(true);
      return;
    }

    if (d.kind === 'resize' && d.nodeId && d.corner && d.origPositions) {
      const orig = d.origPositions[d.nodeId];
      const dx = (e.clientX - d.startX) / zoom;
      const dy = (e.clientY - d.startY) / zoom;
      let { x, y, w, h } = orig;
      if (d.corner.includes('e')) w = Math.max(40, orig.w + dx);
      if (d.corner.includes('s')) h = Math.max(36, orig.h + dy);
      if (d.corner.includes('w')) {
        const nw = Math.max(40, orig.w - dx);
        x = orig.x + (orig.w - nw);
        w = nw;
      }
      if (d.corner.includes('n')) {
        const nh = Math.max(36, orig.h - dy);
        y = orig.y + (orig.h - nh);
        h = nh;
      }
      setNodes((prev) =>
        prev.map((n) => (n.id === d.nodeId ? { ...n, x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) } : n))
      );
      setDirty(true);
    }
  }

  function handlePointerUp() {
    const d = dragRef.current;

    if (d?.kind === 'draw' && d.points && d.points.length > 0 && boardId) {
      const pts = d.points;
      let minX = pts[0].x, maxX = pts[0].x, minY = pts[0].y, maxY = pts[0].y;
      for (const p of pts) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      pushHistory(nodesRef.current);
      const rawNode: WhiteboardNodeItem = {
        id: makeLocalId(),
        boardId,
        type: 'draw',
        frameId: null,
        x: minX - 8,
        y: minY - 8,
        w: Math.max(24, maxX - minX + 16),
        h: Math.max(24, maxY - minY + 16),
        zIndex: 5,
        rotation: 0,
        content: { points: pts },
        style: {
          fill: 'transparent',
          stroke: defaultStroke,
          strokeWidth: defaultStrokeWidth,
          strokeStyle: defaultStrokeStyle,
          opacity: defaultOpacity,
        },
        connector: null,
        linkedEntityType: null,
        linkedEntityId: null,
        syncMode: 'live',
        linkedTask: null,
      };

      // 1. Multi-stroke Auto-Text (only compact, nearby strokes; ignores large lines/shapes)
      if (autoText) {
        setNodes((prev) => [...prev, rawNode]);
        setDirty(true);

        const bucket = pendingTextStrokesRef.current;
        const rawW = maxX - minX;
        const rawH = maxY - minY;
        const isTooBigForChar = Math.max(rawW, rawH) > 160;

        if (!isTooBigForChar) {
          // If the new stroke is far from the pending group, start a fresh group.
          if (bucket.strokes.length > 0) {
            const prevPts = bucket.strokes.flat();
            let pMinX = prevPts[0].x, pMaxX = prevPts[0].x, pMinY = prevPts[0].y, pMaxY = prevPts[0].y;
            for (const p of prevPts) {
              if (p.x < pMinX) pMinX = p.x;
              if (p.x > pMaxX) pMaxX = p.x;
              if (p.y < pMinY) pMinY = p.y;
              if (p.y > pMaxY) pMaxY = p.y;
            }
            const gapX = Math.max(0, minX - pMaxX, pMinX - maxX);
            const gapY = Math.max(0, minY - pMaxY, pMinY - maxY);
            if (Math.hypot(gapX, gapY) > 90) {
              bucket.ids = [];
              bucket.strokes = [];
            }
          }

          bucket.ids.push(rawNode.id);
          bucket.strokes.push(pts);

          if (textFlushTimerRef.current) clearTimeout(textFlushTimerRef.current);
          textFlushTimerRef.current = setTimeout(() => {
            const idsToReplace = [...bucket.ids];
            const groupedStrokes = [...bucket.strokes];
            bucket.ids = [];
            bucket.strokes = [];
            textFlushTimerRef.current = null;

            const matched = recognizeStrokesAsChar(groupedStrokes);
            if (!matched || !boardId) return;

            const flat = groupedStrokes.flat();
            let bMinX = flat[0].x, bMaxX = flat[0].x, bMinY = flat[0].y, bMaxY = flat[0].y;
            for (const p of flat) {
              if (p.x < bMinX) bMinX = p.x;
              if (p.x > bMaxX) bMaxX = p.x;
              if (p.y < bMinY) bMinY = p.y;
              if (p.y > bMaxY) bMaxY = p.y;
            }

            const textNode: WhiteboardNodeItem = {
              id: makeLocalId(),
              boardId,
              type: 'text',
              frameId: null,
              x: Math.round(bMinX),
              y: Math.round(bMinY),
              w: Math.max(44, Math.round(bMaxX - bMinX + 20)),
              h: Math.max(44, Math.round(bMaxY - bMinY + 12)),
              zIndex: 4,
              rotation: 0,
              content: { text: matched.char },
              style: { fill: 'transparent', stroke: defaultStroke, opacity: defaultOpacity },
              connector: null,
              linkedEntityType: null,
              linkedEntityId: null,
              syncMode: 'live',
              linkedTask: null,
            };

            const idSet = new Set(idsToReplace);
            setNodes((prev) => [...prev.filter((n) => !idSet.has(n.id)), textNode]);
            setLastRawStroke({ replacedId: textNode.id, rawNode });
            setNotice(`Recognized "${matched.char}" (${Math.round(matched.confidence * 100)}%).`);
            setDirty(true);
          }, 750);
        }

        setActiveStroke(null);
        dragRef.current = null;
        return;
      }

      // 2. Optional Auto-Shape (rectangle / ellipse / diamond / straight line)
      if (autoShape) {
        const matched = recognizeShape(pts);
        if (matched) {
          const shapeNode: WhiteboardNodeItem =
            matched.kind === 'line'
              ? {
                  id: makeLocalId(),
                  boardId,
                  type: 'line',
                  frameId: null,
                  x: matched.x,
                  y: matched.y,
                  w: matched.w,
                  h: matched.h,
                  zIndex: 3,
                  rotation: 0,
                  content: { points: [matched.p1, matched.p2] },
                  style: {
                    stroke: defaultStroke,
                    strokeWidth: defaultStrokeWidth,
                    strokeStyle: defaultStrokeStyle,
                    opacity: defaultOpacity,
                  },
                  connector: null,
                  linkedEntityType: null,
                  linkedEntityId: null,
                  syncMode: 'live',
                  linkedTask: null,
                }
              : {
                  id: makeLocalId(),
                  boardId,
                  type: matched.kind,
                  frameId: null,
                  x: matched.x,
                  y: matched.y,
                  w: matched.w,
                  h: matched.h,
                  zIndex: 2,
                  rotation: 0,
                  content: { text: '', shapeKind: matched.shapeKind },
                  style: {
                    fill: defaultFill,
                    stroke: defaultStroke,
                    strokeWidth: defaultStrokeWidth,
                    strokeStyle: defaultStrokeStyle,
                    edgeStyle: defaultEdgeStyle,
                    opacity: defaultOpacity,
                  },
                  connector: null,
                  linkedEntityType: null,
                  linkedEntityId: null,
                  syncMode: 'live',
                  linkedTask: null,
                };
          setNodes((prev) => [...prev, shapeNode]);
          setLastRawStroke({ replacedId: shapeNode.id, rawNode });
          const label = matched.shapeKind || (matched.kind === 'shape' ? 'rectangle' : matched.kind);
          setNotice(`Snapped stroke to ${label.replace('_', ' ')}.`);
          setDirty(true);
          setActiveStroke(null);
          dragRef.current = null;
          return;
        }
      }

      setNodes((prev) => [...prev, rawNode]);
      setLastRawStroke(null);
      setDirty(true);
    }

    if (d?.kind === 'create' && draftBox && boardId) {
      const x = Math.round(Math.min(draftBox.x1, draftBox.x2));
      const y = Math.round(Math.min(draftBox.y1, draftBox.y2));
      const rawW = Math.abs(draftBox.x2 - draftBox.x1);
      const rawH = Math.abs(draftBox.y2 - draftBox.y1);
      const w = Math.round(rawW < 16 ? (draftBox.type === 'frame' ? 380 : 180) : rawW);
      const h = Math.round(rawH < 16 ? (draftBox.type === 'frame' ? 280 : draftBox.type === 'diamond' ? 120 : 100) : rawH);

      pushHistory(nodes);
      if (draftBox.type === 'line' || draftBox.type === 'connector') {
        const lineNode: WhiteboardNodeItem = {
          id: makeLocalId(),
          boardId,
          type: 'line',
          frameId: null,
          x,
          y,
          w: Math.max(24, w),
          h: Math.max(24, h),
          zIndex: 3,
          rotation: 0,
          content: {
            text: draftBox.type === 'connector' ? 'arrow' : '',
            points: [
              { x: Math.round(draftBox.x1), y: Math.round(draftBox.y1) },
              {
                x: Math.round(rawW < 10 && rawH < 10 ? draftBox.x1 + 180 : draftBox.x2),
                y: Math.round(rawW < 10 && rawH < 10 ? draftBox.y1 : draftBox.y2),
              },
            ],
          },
          style: {
            stroke: defaultStroke,
            strokeWidth: defaultStrokeWidth,
            strokeStyle: defaultStrokeStyle,
            opacity: defaultOpacity,
          },
          connector: null,
          linkedEntityType: null,
          linkedEntityId: null,
          syncMode: 'live',
          linkedTask: null,
        };
        setNodes((prev) => [...prev, lineNode]);
        setSelectedId(lineNode.id);
      } else {
        const node: WhiteboardNodeItem = {
          id: makeLocalId(),
          boardId,
          type: draftBox.type as WhiteboardNodeType,
          frameId: null,
          x,
          y,
          w,
          h,
          zIndex: draftBox.type === 'frame' ? 0 : 2,
          rotation: 0,
          content: { text: draftBox.type === 'frame' ? 'Section' : '' },
          style: {
            fill: draftBox.type === 'frame' ? 'rgba(139,92,246,0.05)' : defaultFill,
            stroke: draftBox.type === 'frame' ? 'rgba(139,92,246,0.4)' : defaultStroke,
            strokeWidth: defaultStrokeWidth,
            strokeStyle: defaultStrokeStyle,
            edgeStyle: defaultEdgeStyle,
            opacity: defaultOpacity,
          },
          connector: null,
          linkedEntityType: null,
          linkedEntityId: null,
          syncMode: 'live',
          linkedTask: null,
        };
        setNodes((prev) => [...prev, node]);
        setSelectedId(node.id);
      }
      setDirty(true);
      finishToolMaybeReset();
    }

    if (d?.kind === 'lasso' && d.points && d.points.length >= 3) {
      const poly = d.points;
      const inside = (px: number, py: number) => {
        let hit = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
          const xi = poly[i].x, yi = poly[i].y;
          const xj = poly[j].x, yj = poly[j].y;
          const intersect = (yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
          if (intersect) hit = !hit;
        }
        return hit;
      };
      const hits = nodesRef.current
        .filter((n) => n.type !== 'connector' && inside(n.x + n.w / 2, n.y + n.h / 2))
        .map((n) => n.id);
      setSelectedIds(hits);
      setSelectedId(hits[0] ?? null);
      setNotice(hits.length > 0 ? `Selected ${hits.length} item(s) with lasso.` : 'No items inside lasso.');
      setLassoPts(null);
      dragRef.current = null;
      return;
    }

    setActiveStroke(null);
    setDraftBox(null);
    setLassoPts(null);
    dragRef.current = null;
  }

  function handleWheel(e: React.WheelEvent) {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const delta = e.deltaY > 0 ? 0.9 : 1.1;
      setZoom((z) => Math.max(0.05, Math.min(4, Number((z * delta).toFixed(2)))));
    } else {
      setPan((p) => ({ x: p.x - e.deltaX, y: p.y - e.deltaY }));
    }
  }

  const selectedNode = useMemo(() => nodes.find((n) => n.id === selectedId) || null, [nodes, selectedId]);
  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const filteredCatalog = useMemo(() => {
    const q = shapeSearch.trim().toLowerCase();
    if (q) {
      return SHAPE_CATALOG.filter((s) => s.label.toLowerCase().includes(q) || s.kind.includes(q));
    }
    return SHAPE_CATALOG.filter((s) => s.category === shapeCategory);
  }, [shapeCategory, shapeSearch]);

  function applyStyle(patch: Partial<WhiteboardNodeStyle>) {
    if (patch.stroke !== undefined) setDefaultStroke(patch.stroke);
    if (patch.fill !== undefined) setDefaultFill(patch.fill);
    if (patch.strokeWidth !== undefined) setDefaultStrokeWidth(patch.strokeWidth);
    if (patch.strokeStyle !== undefined) setDefaultStrokeStyle(patch.strokeStyle);
    if (patch.edgeStyle !== undefined) setDefaultEdgeStyle(patch.edgeStyle);
    if (patch.opacity !== undefined) setDefaultOpacity(patch.opacity);
    if (selectedId) {
      pushHistory(nodes);
      setNodes((prev) => prev.map((n) => (n.id === selectedId ? { ...n, style: { ...n.style, ...patch } } : n)));
      setDirty(true);
    }
  }

  function updateNodeText(nodeId: string, text: string) {
    setNodes((prev) => prev.map((n) => (n.id === nodeId ? { ...n, content: { ...n.content, text } } : n)));
    setDirty(true);
  }

  function deleteSelectedNode() {
    if (!selectedId) return;
    pushHistory(nodes);
    setNodes((prev) =>
      prev.filter(
        (n) =>
          n.id !== selectedId &&
          n.connector?.fromNodeId !== selectedId &&
          n.connector?.toNodeId !== selectedId
      )
    );
    setSelectedId(null);
    setSelectedIds([]);
    setDeleteConfirm(false);
    setDirty(true);
  }

  function viewportCenter() {
    const rect = stageRef.current?.getBoundingClientRect();
    const cx = ((rect?.width ?? 900) / 2 - pan.x) / zoom;
    const cy = ((rect?.height ?? 560) / 2 - pan.y) / zoom;
    return { x: Math.round(cx), y: Math.round(cy) };
  }

  function insertShapeFromCatalog(kind: ShapeKind) {
    if (!boardId) return;
    const def = SHAPE_CATALOG.find((s) => s.kind === kind);
    if (!def) return;
    const c = viewportCenter();
    const newNode: WhiteboardNodeItem = {
      id: makeLocalId(),
      boardId,
      type: def.nodeType,
      frameId: null,
      x: Math.round(c.x - def.defaultW / 2),
      y: Math.round(c.y - def.defaultH / 2),
      w: def.defaultW,
      h: def.defaultH,
      zIndex: 2,
      rotation: 0,
      content: { text: '', shapeKind: def.kind },
      style: {
        fill: defaultFill,
        stroke: defaultStroke,
        strokeWidth: defaultStrokeWidth,
        strokeStyle: defaultStrokeStyle,
        edgeStyle: defaultEdgeStyle,
        opacity: defaultOpacity,
      },
      connector: null,
      linkedEntityType: null,
      linkedEntityId: null,
      syncMode: 'live',
      linkedTask: null,
    };
    pushHistory(nodesRef.current);
    setNodes((prev) => [...prev, newNode]);
    setSelectedId(newNode.id);
    setSelectedIds([newNode.id]);
    setTool('select');
    setDirty(true);
    setShapesOpen(false);
  }

  function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !boardId) return;
    if (!/^image\/(png|jpeg|webp|gif)$/i.test(file.type)) {
      setError('Only PNG, JPEG, WebP, or GIF images are supported.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError('Image must be 2 MB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const src = typeof reader.result === 'string' ? reader.result : '';
      if (!src) return;
      const c = viewportCenter();
      const imgNode: WhiteboardNodeItem = {
        id: makeLocalId(),
        boardId,
        type: 'image',
        frameId: null,
        x: Math.round(c.x - 160),
        y: Math.round(c.y - 110),
        w: 320,
        h: 220,
        zIndex: 2,
        rotation: 0,
        content: { src, title: file.name },
        style: { stroke: 'var(--line)', strokeWidth: 1, opacity: 1 },
        connector: null,
        linkedEntityType: null,
        linkedEntityId: null,
        syncMode: 'live',
        linkedTask: null,
      };
      pushHistory(nodesRef.current);
      setNodes((prev) => [...prev, imgNode]);
      setSelectedId(imgNode.id);
      setDirty(true);
      setNotice(`Inserted image "${file.name}".`);
    };
    reader.readAsDataURL(file);
  }

  function insertWebEmbed() {
    if (!boardId) return;
    const raw = embedUrl.trim();
    if (!raw) return;
    let parsed: URL;
    try {
      parsed = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('Invalid protocol');
    } catch {
      setError('Enter a valid http:// or https:// URL.');
      return;
    }
    const c = viewportCenter();
    const node: WhiteboardNodeItem = {
      id: makeLocalId(),
      boardId,
      type: 'embed',
      frameId: null,
      x: Math.round(c.x - 150),
      y: Math.round(c.y - 70),
      w: 300,
      h: 140,
      zIndex: 2,
      rotation: 0,
      content: { url: parsed.toString(), title: embedTitle.trim() || parsed.hostname },
      style: { fill: '#111827', stroke: '#06b6d4', strokeWidth: 1.5, edgeStyle: 'rounded', opacity: 1 },
      connector: null,
      linkedEntityType: null,
      linkedEntityId: null,
      syncMode: 'live',
      linkedTask: null,
    };
    pushHistory(nodesRef.current);
    setNodes((prev) => [...prev, node]);
    setSelectedId(node.id);
    setEmbedUrl('');
    setEmbedTitle('');
    setEmbedModalOpen(false);
    setDirty(true);
  }

  function generateFromText() {
    if (!boardId) return;
    const raw = textDiagInput.trim();
    if (!raw) return;
    const steps = raw
      .split(/\s*(?:->|→|\n)+\s*/)
      .map((s) => s.replace(/^[-*•\d.]+\s*/, '').trim())
      .filter(Boolean)
      .slice(0, 12);
    if (steps.length === 0) return;

    const c = viewportCenter();
    const w = 175;
    const h = 86;
    const gap = 64;
    const totalW = steps.length * w + (steps.length - 1) * gap;
    const startX = Math.round(c.x - totalW / 2);
    const y = Math.round(c.y - h / 2);

    const created: WhiteboardNodeItem[] = [];
    const createdIds: string[] = [];
    steps.forEach((label, idx) => {
      const nid = makeLocalId();
      createdIds.push(nid);
      const isEnd = idx === 0 || idx === steps.length - 1;
      created.push({
        id: nid,
        boardId,
        type: 'shape',
        frameId: null,
        x: startX + idx * (w + gap),
        y,
        w,
        h,
        zIndex: 2,
        rotation: 0,
        content: { text: label, shapeKind: isEnd ? 'terminator' : 'rounded_rect' },
        style: {
          fill: isEnd ? 'rgba(6,182,212,0.14)' : 'rgba(139,92,246,0.14)',
          stroke: isEnd ? '#06b6d4' : '#8b5cf6',
          strokeWidth: 1.8,
          opacity: 1,
        },
        connector: null,
        linkedEntityType: null,
        linkedEntityId: null,
        syncMode: 'live',
        linkedTask: null,
      });
      if (idx > 0) {
        created.push({
          id: makeLocalId(),
          boardId,
          type: 'connector',
          frameId: null,
          x: 0,
          y: 0,
          w: 60,
          h: 20,
          zIndex: 1,
          rotation: 0,
          content: { text: '' },
          style: { stroke: '#8b5cf6', strokeWidth: 2 },
          connector: { fromNodeId: createdIds[idx - 1], toNodeId: nid },
          linkedEntityType: null,
          linkedEntityId: null,
          syncMode: 'live',
          linkedTask: null,
        });
      }
    });

    pushHistory(nodesRef.current);
    setNodes((prev) => [...prev, ...created]);
    setTextDiagOpen(false);
    setDirty(true);
    setNotice(`Generated ${steps.length} diagram nodes from text.`);
  }

  function generateFromMermaid() {
    if (!boardId) return;
    const lines = mermaidInput
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !/^(flowchart|graph)\s/i.test(l) && !l.startsWith('%%'));

    const nodeMeta = new Map<string, { label: string; shapeKind: ShapeKind; nodeType: 'shape' | 'ellipse' | 'diamond' }>();
    const edges: { from: string; to: string }[] = [];

    const parseToken = (tok: string) => {
      const m = tok.trim().match(/^([A-Za-z0-9_]+)(?:\(\(([^)]+)\)\)|\{([^}]+)\}|\[([^\]]+)\]|\(([^)]+)\))?$/);
      if (!m) return null;
      const key = m[1];
      const existing = nodeMeta.get(key);
      if (m[2]) nodeMeta.set(key, { label: m[2].trim(), shapeKind: 'circle', nodeType: 'ellipse' });
      else if (m[3]) nodeMeta.set(key, { label: m[3].trim(), shapeKind: 'diamond', nodeType: 'diamond' });
      else if (m[4]) nodeMeta.set(key, { label: m[4].trim(), shapeKind: 'rounded_rect', nodeType: 'shape' });
      else if (m[5]) nodeMeta.set(key, { label: m[5].trim(), shapeKind: 'terminator', nodeType: 'shape' });
      else if (!existing) nodeMeta.set(key, { label: key, shapeKind: 'rounded_rect', nodeType: 'shape' });
      return key;
    };

    for (const line of lines) {
      const parts = line.split(/\s*(?:-->|->)\s*/);
      if (parts.length < 2) {
        parseToken(line);
        continue;
      }
      for (let i = 0; i < parts.length - 1; i += 1) {
        const from = parseToken(parts[i]);
        const to = parseToken(parts[i + 1]);
        if (from && to) edges.push({ from, to });
      }
    }

    const keys = Array.from(nodeMeta.keys());
    if (keys.length === 0) {
      setError('No Mermaid nodes found. Try: A[Start] --> B{Valid?}');
      return;
    }

    const c = viewportCenter();
    const cols = Math.min(4, Math.max(2, Math.ceil(Math.sqrt(keys.length))));
    const created: WhiteboardNodeItem[] = [];
    const idMap = new Map<string, string>();
    const startX = Math.round(c.x - (cols * 230) / 2);
    const startY = Math.round(c.y - 120);

    keys.forEach((k, i) => {
      const meta = nodeMeta.get(k)!;
      const nid = makeLocalId();
      idMap.set(k, nid);
      const col = i % cols;
      const row = Math.floor(i / cols);
      created.push({
        id: nid,
        boardId,
        type: meta.nodeType,
        frameId: null,
        x: startX + col * 230,
        y: startY + row * 150,
        w: meta.nodeType === 'diamond' ? 140 : 170,
        h: meta.nodeType === 'diamond' ? 115 : 86,
        zIndex: 2,
        rotation: 0,
        content: { text: meta.label, shapeKind: meta.shapeKind },
        style: {
          fill: meta.nodeType === 'diamond' ? 'rgba(245,158,11,0.12)' : 'rgba(139,92,246,0.14)',
          stroke: meta.nodeType === 'diamond' ? '#f59e0b' : '#8b5cf6',
          strokeWidth: 1.8,
          opacity: 1,
        },
        connector: null,
        linkedEntityType: null,
        linkedEntityId: null,
        syncMode: 'live',
        linkedTask: null,
      });
    });

    edges.forEach((e) => {
      const fromNodeId = idMap.get(e.from);
      const toNodeId = idMap.get(e.to);
      if (!fromNodeId || !toNodeId) return;
      created.push({
        id: makeLocalId(),
        boardId,
        type: 'connector',
        frameId: null,
        x: 0,
        y: 0,
        w: 60,
        h: 20,
        zIndex: 1,
        rotation: 0,
        content: { text: '' },
        style: { stroke: '#8b5cf6', strokeWidth: 2 },
        connector: { fromNodeId, toNodeId },
        linkedEntityType: null,
        linkedEntityId: null,
        syncMode: 'live',
        linkedTask: null,
      });
    });

    pushHistory(nodesRef.current);
    setNodes((prev) => [...prev, ...created]);
    setMermaidOpen(false);
    setDirty(true);
    setNotice(`Imported ${keys.length} node(s) and ${edges.length} connector(s) from Mermaid.`);
  }

  function openWireframeToCode() {
    const items = nodes.filter((n) => n.type !== 'connector' && n.type !== 'draw' && n.type !== 'line');
    if (items.length === 0) {
      setGeneratedCode('// Add some shapes or frames first to generate wireframe code.');
    } else {
      const minX = Math.min(...items.map((n) => n.x));
      const minY = Math.min(...items.map((n) => n.y));
      const lines = items.map((n) => {
        const x = Math.round(n.x - minX);
        const y = Math.round(n.y - minY);
        const label = (n.content.text || n.content.title || n.content.shapeKind || n.type).replace(/</g, '&lt;');
        return `      <div style={{ position: 'absolute', left: ${x}, top: ${y}, width: ${n.w}, height: ${n.h}, border: '1px solid #334155', borderRadius: 10, padding: 12 }}>\n        ${label}\n      </div>`;
      });
      setGeneratedCode(
        `export function GeneratedWireframe() {\n  return (\n    <div style={{ position: 'relative', minHeight: 500, background: '#080B12', color: '#F8FAFC' }}>\n${lines.join('\n')}\n    </div>\n  );\n}`
      );
    }
    setMoreMenuOpen(false);
    setCodeModalOpen(true);
  }

  async function convertSelected() {
    if (!boardId || !selectedNode || !convProjectId) return;
    setConverting(true);
    setError('');
    try {
      await saveBoard();
      const targets =
        selectedNode.type === 'frame'
          ? nodes.filter((n) => n.frameId === selectedNode.id && n.type !== 'connector' && n.type !== 'draw' && !n.linkedEntityId).map((n) => n.id)
          : [selectedNode.id];
      const res = await api<{ results: { createdTasks: { code: string }[] } }>(`/whiteboards/${boardId}/convert`, {
        method: 'POST',
        body: {
          mode: selectedNode.type === 'frame' ? 'frame_parent' : 'single',
          projectId: convProjectId,
          status: convStatus,
          priority: convPriority,
          assigneeId: convAssignee || null,
          dueDate: convDue || null,
          nodeIds: targets.length > 0 ? targets : [selectedNode.id],
          keepLiveEmbed: true,
        },
      });
      setConvertOpen(false);
      setNotice(`Created ${res.results.createdTasks.length} synced task(s): ${res.results.createdTasks.map((t) => t.code).join(', ')}`);
      await load();
    } catch (err: any) {
      setError(err?.message || 'Failed to convert to task');
    } finally {
      setConverting(false);
    }
  }

  if (loading && !data) return <DetailSkeleton label="Loading whiteboard" />;
  if (error && !data) {
    return (
      <ErrorBanner
        title="Could not load whiteboard"
        message={error}
        actions={<Link href="/whiteboards" className="btn btn-sm">Back to whiteboards</Link>}
      />
    );
  }

  const connectors = nodes.filter((n) => n.type === 'connector' && n.connector);
  const drawNodes = nodes.filter((n) => (n.type === 'draw' || n.type === 'line') && n.content?.points?.length);
  const shapeNodes = nodes.filter((n) => n.type !== 'connector' && n.type !== 'draw' && n.type !== 'line').sort((a, b) => a.zIndex - b.zIndex);
  const showProps = selectedNode !== null || ['shape', 'diamond', 'ellipse', 'draw', 'line', 'connector', 'bucket'].includes(tool);
  const curStyle = selectedNode?.style || {};

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, height: 'calc(100vh - 104px)', minHeight: 580 }}>
      {error && <ErrorBanner message={error} />}
      {notice && (
        <div className="success-banner" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '8px 12px' }} role="status">
          <span>{notice}</span>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            {lastRawStroke && (
              <button type="button" className="btn btn-secondary btn-sm" style={{ minHeight: 24, padding: '2px 8px' }} onClick={keepRawStroke}>
                Keep raw stroke
              </button>
            )}
            <button type="button" className="btn btn-ghost btn-sm" style={{ minHeight: 22, padding: '2px 6px' }} onClick={() => { setNotice(''); setLastRawStroke(null); }}>
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Compact Non-Overlapping Board Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
          padding: '2px 2px 4px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <Link href="/whiteboards" className="btn btn-ghost btn-sm" style={{ paddingLeft: 6, paddingRight: 8 }}>
            ← Boards
          </Link>
          <span style={{ width: 1, height: 18, background: 'var(--line)' }} aria-hidden="true" />
          <input
            value={boardTitle}
            onChange={(e) => {
              setBoardTitle(e.target.value);
              setDirty(true);
            }}
            aria-label="Whiteboard title"
            placeholder="Untitled board"
            style={{
              background: 'transparent',
              border: '1px solid transparent',
              borderRadius: 6,
              padding: '4px 8px',
              outline: 'none',
              color: 'var(--text)',
              fontSize: 15,
              fontWeight: 600,
              minWidth: 120,
              maxWidth: 280,
            }}
          />
          <span className="small soft" style={{ whiteSpace: 'nowrap' }}>
            {saving ? 'Saving…' : dirty ? 'Unsaved changes' : 'Saved'}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={fitView}
            title="Fit all items in view (Shift+1)"
          >
            Fit
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setClearConfirm(true)}
            title="Clear canvas"
            style={{ color: 'var(--danger-text)' }}
          >
            Clear
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void saveBoard()} disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>

      {/* Full-Bleed Excalidraw Canvas Stage */}
      <div
        ref={stageRef}
        data-canvas-bg="1"
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onWheel={handleWheel}
        style={{
          flex: 1,
          position: 'relative',
          overflow: 'hidden',
          borderRadius: 12,
          border: '1px solid var(--line)',
          backgroundColor: '#0b0e17',
          backgroundImage: showGrid ? 'radial-gradient(rgba(148,163,184,0.16) 1px, transparent 1px)' : 'none',
          backgroundSize: `${Math.max(14, 24 * zoom)}px ${Math.max(14, 24 * zoom)}px`,
          backgroundPosition: `${pan.x}px ${pan.y}px`,
          cursor:
            tool === 'hand' || spaceDown
              ? 'grab'
              : tool === 'select'
                ? 'default'
                : tool === 'eraser'
                  ? 'cell'
                  : 'crosshair',
          userSelect: 'none',
          touchAction: 'none',
        }}
      >
        {/* Top-Center Floating Excalidraw Toolbar (solo — zero overlap) */}
        <div
          onPointerDown={(e) => e.stopPropagation()}
          role="toolbar"
          aria-label="Drawing tools"
          style={{
            position: 'absolute',
            top: 12,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 30,
            display: 'flex',
            alignItems: 'center',
            gap: 2,
            padding: 5,
            maxWidth: 'calc(100% - 24px)',
            overflowX: 'auto',
            borderRadius: 12,
            border: '1px solid var(--line)',
            background: 'rgba(17, 24, 39, 0.94)',
            backdropFilter: 'blur(12px)',
            boxShadow: '0 8px 28px rgba(0,0,0,0.45)',
          }}
        >
          <button
            type="button"
            onClick={() => setToolLocked((l) => !l)}
            title={toolLocked ? 'Unlock active tool' : 'Keep selected tool active'}
            style={{
              width: 34,
              height: 34,
              borderRadius: 8,
              display: 'grid',
              placeItems: 'center',
              background: toolLocked ? 'var(--brand-soft)' : 'transparent',
              color: toolLocked ? 'var(--brand-text)' : 'var(--text-soft)',
            }}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              {toolLocked ? (
                <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 018 0v4" /></>
              ) : (
                <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 017.5-2" /></>
              )}
            </svg>
          </button>
          <span style={{ width: 1, height: 22, background: 'var(--line)', margin: '0 3px' }} />
          {TOOL_BUTTONS.map((tb) => {
            const active = tool === tb.id;
            return (
              <button
                key={tb.id}
                type="button"
                onClick={() => {
                  setTool(tb.id);
                  setConnectFromId(null);
                  setMoreMenuOpen(false);
                }}
                title={`${tb.label} (${tb.key})`}
                aria-label={tb.label}
                aria-pressed={active}
                style={{
                  width: 36,
                  height: 34,
                  borderRadius: 8,
                  display: 'grid',
                  placeItems: 'center',
                  position: 'relative',
                  background: active ? 'var(--brand-soft)' : 'transparent',
                  color: active ? '#ddd6fe' : 'var(--text-muted)',
                  border: active ? '1px solid var(--brand-border)' : '1px solid transparent',
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  {tb.icon}
                </svg>
                <span style={{ position: 'absolute', right: 3, bottom: 1, fontSize: 8.5, opacity: 0.55, fontFamily: 'var(--mono)' }}>
                  {tb.key}
                </span>
              </button>
            );
          })}
          <span style={{ width: 1, height: 22, background: 'var(--line)', margin: '0 3px' }} />
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              onClick={() => setMoreMenuOpen((v) => !v)}
              title="More tools & AI Generate"
              aria-label="More tools"
              aria-expanded={moreMenuOpen}
              style={{
                width: 34,
                height: 34,
                borderRadius: 8,
                display: 'grid',
                placeItems: 'center',
                background: moreMenuOpen || ['laser', 'bucket', 'lasso'].includes(tool) ? 'var(--brand-soft)' : 'transparent',
                color: moreMenuOpen || ['laser', 'bucket', 'lasso'].includes(tool) ? '#ddd6fe' : 'var(--text-muted)',
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="5" cy="12" r="1.5" fill="currentColor" />
                <circle cx="12" cy="12" r="1.5" fill="currentColor" />
                <circle cx="19" cy="12" r="1.5" fill="currentColor" />
              </svg>
            </button>
          </div>
          <input
            ref={imageInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            style={{ display: 'none' }}
            onChange={handleImageUpload}
          />
        </div>

        {/* More Tools Dropdown Menu (outside overflow-x toolbar so it never clips) */}
        {moreMenuOpen && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            role="menu"
            style={{
              position: 'absolute',
              top: 62,
              left: '50%',
              transform: 'translateX(140px)',
              zIndex: 45,
              width: 248,
              padding: 6,
              borderRadius: 12,
              border: '1px solid var(--line)',
              background: 'rgba(17, 24, 39, 0.98)',
              backdropFilter: 'blur(14px)',
              boxShadow: '0 16px 40px rgba(0,0,0,0.55)',
              display: 'flex',
              flexDirection: 'column',
              gap: 2,
            }}
          >
            {[
              { label: 'Insert image', key: '9', action: () => { setMoreMenuOpen(false); imageInputRef.current?.click(); }, icon: <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="8.5" cy="9.5" r="1.5" /><path d="M21 15l-5-5L5 20" /></> },
              { label: 'Frame tool', key: 'F', action: () => { setTool('frame'); setMoreMenuOpen(false); }, active: tool === 'frame', icon: <path d="M4 9h16M4 15h16M9 4v16M15 4v16" /> },
              { label: 'Web Embed', key: '', action: () => { setMoreMenuOpen(false); setEmbedModalOpen(true); }, icon: <><path d="M9 18l-6-6 6-6" /><path d="M15 6l6 6-6 6" /></> },
              { label: 'Draw to shape', key: 'Shift+X', action: () => { setAutoShape((v) => !v); setAutoText(false); setTool('draw'); setMoreMenuOpen(false); setNotice('Draw to shape ready — draw loops, triangles, polygons, or stars with Pen.'); }, active: autoShape && tool === 'draw', icon: <><circle cx="9" cy="9" r="5" /><rect x="10" y="10" width="9" height="9" rx="1.5" /></> },
              { label: 'Laser pointer', key: 'K', action: () => { setTool('laser'); setMoreMenuOpen(false); }, active: tool === 'laser', icon: <><path d="M15 4l5 5L8 21H3v-5L15 4z" /><path d="M12 7l5 5" /></> },
              { label: 'Bucket fill', key: 'B', action: () => { setTool('bucket'); setMoreMenuOpen(false); }, active: tool === 'bucket', icon: <><path d="M19 11l-8-8-8.5 8.5a2.12 2.12 0 000 3l5 5a2.12 2.12 0 003 0L19 11z" /><path d="M20 16s2 2.2 2 3.5a2 2 0 11-4 0c0-1.3 2-3.5 2-3.5z" /></> },
              { label: 'Lasso selection', key: '', action: () => { setTool('lasso'); setMoreMenuOpen(false); }, active: tool === 'lasso', icon: <path d="M7 22a5 5 0 01-2-4c0-2.5 2-4.5 5-4.5 3.5 0 8-2.5 8-6 0-2.5-2.5-4.5-6-4.5S4 5.5 4 9c0 3 3 5.5 7 5.5" /> },
            ].map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                onClick={item.action}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '8px 10px',
                  borderRadius: 8,
                  fontSize: 13,
                  color: item.active ? '#ddd6fe' : 'var(--text-secondary)',
                  background: item.active ? 'var(--brand-soft)' : 'transparent',
                  textAlign: 'left',
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    {item.icon}
                  </svg>
                  {item.label}
                </span>
                {item.key && <span style={{ fontSize: 11, color: 'var(--text-soft)', fontFamily: 'var(--mono)' }}>{item.key}</span>}
              </button>
            ))}

            <div style={{ borderTop: '1px solid var(--line-subtle)', margin: '4px 4px 2px', padding: '8px 6px 4px', fontSize: 11, fontWeight: 600, color: 'var(--text-soft)' }}>
              Generate
            </div>
            <button
              type="button"
              role="menuitem"
              onClick={() => { setMoreMenuOpen(false); setTextDiagOpen(true); }}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 10px', borderRadius: 8, fontSize: 13, color: 'var(--text-secondary)' }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="3" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4" /></svg>
                Text to diagram
              </span>
              <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 6px', borderRadius: 999, background: 'var(--brand-soft)', color: '#c4b5fd', border: '1px solid var(--brand-border)' }}>AI</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => { setMoreMenuOpen(false); setMermaidOpen(true); }}
              style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderRadius: 8, fontSize: 13, color: 'var(--text-secondary)', textAlign: 'left' }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M4 5l8 7 8-7M12 12v7" /></svg>
              Mermaid to Excalidraw
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={openWireframeToCode}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 10px', borderRadius: 8, fontSize: 13, color: 'var(--text-secondary)' }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M16 18l6-6-6-6M8 6l-6 6 6 6" /></svg>
                Wireframe to code
              </span>
              <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 6px', borderRadius: 999, background: 'var(--brand-soft)', color: '#c4b5fd', border: '1px solid var(--brand-border)' }}>AI</span>
            </button>
          </div>
        )}

        {/* Bottom-Right Mode & View Toggles Pill */}
        <div
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            bottom: 12,
            right: 12,
            zIndex: 30,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            padding: 4,
            borderRadius: 10,
            border: '1px solid var(--line)',
            background: 'rgba(17, 24, 39, 0.94)',
            backdropFilter: 'blur(12px)',
          }}
        >
          <button
            type="button"
            className={`btn btn-sm ${autoShape ? 'btn-secondary' : 'btn-ghost'}`}
            aria-pressed={autoShape}
            onClick={() => {
              setAutoShape((prev) => {
                const next = !prev;
                if (next) {
                  setAutoText(false);
                  if (textFlushTimerRef.current) {
                    clearTimeout(textFlushTimerRef.current);
                    textFlushTimerRef.current = null;
                  }
                  pendingTextStrokesRef.current = { ids: [], strokes: [] };
                }
                return next;
              });
            }}
            title="Automatically turn drawn loops/lines into clean shapes"
            style={{
              minHeight: 28,
              padding: '4px 10px',
              ...(autoShape ? { borderColor: 'var(--brand-border)', color: 'var(--brand-text)', background: 'var(--brand-soft)' } : {}),
            }}
          >
            Auto-Shape
          </button>
          <button
            type="button"
            className={`btn btn-sm ${autoText ? 'btn-secondary' : 'btn-ghost'}`}
            aria-pressed={autoText}
            onClick={() => {
              setAutoText((prev) => {
                const next = !prev;
                if (next) {
                  setTool('draw');
                  setAutoShape(false);
                  setNotice('Auto-Text ON: write a clear block letter or digit (A–Z, 0–9) with the Pen.');
                } else {
                  if (textFlushTimerRef.current) {
                    clearTimeout(textFlushTimerRef.current);
                    textFlushTimerRef.current = null;
                  }
                  pendingTextStrokesRef.current = { ids: [], strokes: [] };
                }
                return next;
              });
            }}
            title="Recognize hand-drawn block letters & digits (A–Z, 0–9) as text"
            style={{
              minHeight: 28,
              padding: '4px 10px',
              ...(autoText ? { borderColor: 'var(--accent-2-border)', color: 'var(--accent-2-text)', background: 'var(--accent-2-soft)' } : {}),
            }}
          >
            Auto-Text
          </button>
          <span style={{ width: 1, height: 18, background: 'var(--line)', margin: '0 2px' }} aria-hidden="true" />
          <button
            type="button"
            className={`btn btn-sm ${sketchy ? 'btn-secondary' : 'btn-ghost'}`}
            onClick={() => setSketchy((s) => !s)}
            title="Toggle hand-drawn sketchy stroke"
            style={{ minHeight: 28, padding: '4px 10px' }}
          >
            {sketchy ? 'Sketchy' : 'Clean'}
          </button>
          <button
            type="button"
            className={`btn btn-sm ${showGrid ? 'btn-secondary' : 'btn-ghost'}`}
            onClick={() => setShowGrid((g) => !g)}
            aria-pressed={showGrid}
            style={{ minHeight: 28, padding: '4px 10px' }}
          >
            Grid
          </button>
        </div>

        {/* Left Excalidraw Properties Panel */}
        {showProps && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              position: 'absolute',
              left: 12,
              top: 12,
              zIndex: 25,
              width: 210,
              padding: 12,
              borderRadius: 12,
              border: '1px solid var(--line)',
              background: 'rgba(17, 24, 39, 0.94)',
              backdropFilter: 'blur(12px)',
              boxShadow: '0 8px 28px rgba(0,0,0,0.4)',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div>
              <div style={{ fontSize: 11, color: 'var(--text-soft)', marginBottom: 6 }}>Stroke</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {STROKE_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => applyStyle({ stroke: c })}
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: 6,
                      background: c,
                      border: (curStyle.stroke ?? defaultStroke) === c ? '2px solid #8b5cf6' : '1px solid rgba(255,255,255,0.2)',
                    }}
                  />
                ))}
              </div>
            </div>

            <div>
              <div style={{ fontSize: 11, color: 'var(--text-soft)', marginBottom: 6 }}>Background</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {FILL_COLORS.map((f) => (
                  <button
                    key={f.label}
                    type="button"
                    title={f.label}
                    onClick={() => applyStyle({ fill: f.value })}
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: 6,
                      background: f.value === 'transparent' ? 'linear-gradient(135deg, #111827 45%, #ef4444 50%, #111827 55%)' : f.value,
                      border: (curStyle.fill ?? defaultFill) === f.value ? '2px solid #8b5cf6' : '1px solid var(--line-strong)',
                    }}
                  />
                ))}
              </div>
            </div>

            <div>
              <div style={{ fontSize: 11, color: 'var(--text-soft)', marginBottom: 6 }}>Stroke width</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
                {[1.5, 2.5, 4.5].map((w, i) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => applyStyle({ strokeWidth: w })}
                    style={{
                      height: 28,
                      borderRadius: 6,
                      border: `1px solid ${(curStyle.strokeWidth ?? defaultStrokeWidth) === w ? 'var(--brand)' : 'var(--line)'}`,
                      background: (curStyle.strokeWidth ?? defaultStrokeWidth) === w ? 'var(--brand-soft)' : 'var(--bg-secondary)',
                      fontSize: 11,
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {['Thin', 'Med', 'Bold'][i]}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div style={{ fontSize: 11, color: 'var(--text-soft)', marginBottom: 6 }}>Stroke style</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
                {(['solid', 'dashed', 'dotted'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => applyStyle({ strokeStyle: s })}
                    style={{
                      height: 28,
                      borderRadius: 6,
                      border: `1px solid ${(curStyle.strokeStyle ?? defaultStrokeStyle) === s ? 'var(--brand)' : 'var(--line)'}`,
                      background: (curStyle.strokeStyle ?? defaultStrokeStyle) === s ? 'var(--brand-soft)' : 'var(--bg-secondary)',
                      fontSize: 10.5,
                      color: 'var(--text-secondary)',
                      textTransform: 'capitalize',
                    }}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-soft)', marginBottom: 4 }}>
                <span>Opacity</span>
                <span className="tabular">{Math.round((curStyle.opacity ?? defaultOpacity) * 100)}%</span>
              </div>
              <input
                type="range"
                min={20}
                max={100}
                value={Math.round((curStyle.opacity ?? defaultOpacity) * 100)}
                onChange={(e) => applyStyle({ opacity: Number(e.target.value) / 100 })}
                style={{ width: '100%', accentColor: '#8b5cf6' }}
              />
            </div>

            {selectedNode && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, borderTop: '1px solid var(--line-subtle)', paddingTop: 10 }}>
                {selectedNode.linkedTask && !('redacted' in selectedNode.linkedTask) ? (
                  <Link href={`/projects/${selectedNode.linkedTask.projectId}`} className="btn btn-secondary btn-sm" style={{ width: '100%' }}>
                    Open {selectedNode.linkedTask.code}
                  </Link>
                ) : selectedNode.type !== 'draw' && selectedNode.type !== 'line' ? (
                  <button type="button" className="btn btn-primary btn-sm" style={{ width: '100%' }} onClick={() => setConvertOpen(true)}>
                    {selectedNode.type === 'frame' ? 'Batch convert' : 'Convert to task'}
                  </button>
                ) : null}
                <button type="button" className="btn btn-danger btn-sm" style={{ width: '100%' }} onClick={() => setDeleteConfirm(true)}>
                  Delete
                </button>
              </div>
            )}
          </div>
        )}

        {/* Bottom-Left Shapes Library (above Zoom + Undo/Redo pill) */}
        <div
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            bottom: 58,
            left: 12,
            zIndex: 35,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            gap: 8,
          }}
        >
          {shapesOpen && (
            <div
              role="dialog"
              aria-label="Shape library"
              style={{
                width: 312,
                maxHeight: 372,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                padding: 12,
                borderRadius: 12,
                border: '1px solid var(--line)',
                background: 'rgba(17, 24, 39, 0.98)',
                backdropFilter: 'blur(14px)',
                boxShadow: '0 16px 40px rgba(0,0,0,0.55)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text)' }}>Shapes</span>
                <input
                  value={shapeSearch}
                  onChange={(e) => setShapeSearch(e.target.value)}
                  placeholder="Search shapes…"
                  className="input"
                  style={{ height: 28, minHeight: 28, padding: '2px 8px', fontSize: 11.5, maxWidth: 165 }}
                />
              </div>

              {!shapeSearch.trim() && (
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  {SHAPE_CATEGORIES.map((cat) => (
                    <button
                      key={cat.key}
                      type="button"
                      onClick={() => setShapeCategory(cat.key)}
                      style={{
                        padding: '3px 8px',
                        borderRadius: 6,
                        fontSize: 11,
                        fontWeight: 500,
                        border: `1px solid ${shapeCategory === cat.key ? 'var(--brand-border)' : 'var(--line)'}`,
                        background: shapeCategory === cat.key ? 'var(--brand-soft)' : 'var(--bg-secondary)',
                        color: shapeCategory === cat.key ? '#ddd6fe' : 'var(--text-soft)',
                      }}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
              )}

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                  gap: 6,
                  overflowY: 'auto',
                  paddingRight: 2,
                }}
              >
                {filteredCatalog.map((def) => (
                  <button
                    key={def.kind}
                    type="button"
                    onClick={() => insertShapeFromCatalog(def.kind)}
                    title={`Add ${def.label}`}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 4,
                      padding: '8px 4px',
                      borderRadius: 8,
                      border: '1px solid var(--line)',
                      background: 'var(--bg-secondary)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <ShapeIcon kind={def.kind} size={24} />
                    <span style={{ fontSize: 9.5, lineHeight: 1.15, textAlign: 'center', color: 'var(--text-soft)' }}>
                      {def.label}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => setShapesOpen((v) => !v)}
            aria-expanded={shapesOpen}
            className="btn btn-sm"
            style={{
              height: 32,
              minHeight: 32,
              padding: '0 12px',
              borderRadius: 10,
              border: `1px solid ${shapesOpen ? 'var(--brand-border)' : 'var(--line)'}`,
              background: shapesOpen ? 'var(--brand-soft)' : 'rgba(17,24,39,0.92)',
              color: shapesOpen ? '#ddd6fe' : 'var(--text-secondary)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12,
              fontWeight: 500,
              boxShadow: '0 4px 16px rgba(0,0,0,0.35)',
            }}
          >
            <ShapeIcon kind="hexagon" size={14} />
            Shapes
          </button>
        </div>

        {/* Bottom-Left Zoom + Undo/Redo Pill */}
        <div
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            bottom: 12,
            left: 12,
            zIndex: 30,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 2, padding: '3px 6px', borderRadius: 10, border: '1px solid var(--line)', background: 'rgba(17,24,39,0.92)' }}>
            <button type="button" className="btn-icon" style={{ width: 28, height: 28, minHeight: 28 }} onClick={() => setZoom((z) => Math.max(0.05, Number((z - 0.1).toFixed(2))))}>−</button>
            <button type="button" onClick={() => { setZoom(1); setPan({ x: 100, y: 80 }); }} className="tabular small" style={{ minWidth: 46, color: 'var(--text-secondary)' }}>
              {Math.round(zoom * 100)}%
            </button>
            <button type="button" className="btn-icon" style={{ width: 28, height: 28, minHeight: 28 }} onClick={() => setZoom((z) => Math.min(4, Number((z + 0.1).toFixed(2))))}>+</button>
          </div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 2, padding: '3px 4px', borderRadius: 10, border: '1px solid var(--line)', background: 'rgba(17,24,39,0.92)' }}>
            <button type="button" className="btn-icon" style={{ width: 28, height: 28, minHeight: 28 }} onClick={undo} disabled={history.length === 0} title="Undo (Ctrl+Z)">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 010 12h-1" /></svg>
            </button>
            <button type="button" className="btn-icon" style={{ width: 28, height: 28, minHeight: 28 }} onClick={redo} disabled={future.length === 0} title="Redo (Ctrl+Shift+Z)">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M15 14l5-5-5-5" /><path d="M20 9H10a6 6 0 000 12h1" /></svg>
            </button>
          </div>
        </div>

        {/* World Space Layer */}
        <div
          data-canvas-bg="1"
          style={{
            position: 'absolute',
            inset: 0,
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: '0 0',
          }}
        >
          {/* SVG Layer: Connectors, Freehand Pen, Lines, Live Previews */}
          <svg
            style={{
              position: 'absolute',
              left: -3000,
              top: -3000,
              width: 9000,
              height: 6000,
              pointerEvents: 'none',
              overflow: 'visible',
              zIndex: 12,
            }}
          >
            <defs>
              <filter id="excali-rough">
                <feTurbulence type="fractalNoise" baseFrequency="0.03" numOctaves="2" result="noise" />
                <feDisplacementMap in="SourceGraphic" in2="noise" scale="1.8" />
              </filter>
              <marker id="excali-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="currentColor" />
              </marker>
              <marker id="excali-arrow-purple" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#8b5cf6" />
              </marker>
            </defs>

            <g filter={sketchy ? 'url(#excali-rough)' : undefined}>
              {connectors.map((c) => {
                const from = c.connector ? nodeMap.get(c.connector.fromNodeId) : undefined;
                const to = c.connector ? nodeMap.get(c.connector.toNodeId) : undefined;
                if (!from || !to) return null;
                const x1 = from.x + from.w + 3000;
                const y1 = from.y + from.h / 2 + 3000;
                const x2 = to.x + 3000;
                const y2 = to.y + to.h / 2 + 3000;
                const midX = (x1 + x2) / 2;
                return (
                  <path
                    key={c.id}
                    d={`M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`}
                    fill="none"
                    stroke={c.style.stroke || '#8b5cf6'}
                    strokeWidth={c.style.strokeWidth || 2}
                    strokeDasharray={dashForStyle(c.style.strokeStyle)}
                    markerEnd="url(#excali-arrow-purple)"
                  />
                );
              })}

              {drawNodes.map((dn) => {
                const pts = dn.content.points || [];
                const isArrow = dn.type === 'line' && dn.content.text === 'arrow';
                return (
                  <path
                    key={dn.id}
                    d={pointsToSmoothPath(pts, 3000, 3000)}
                    fill="none"
                    stroke={dn.style.stroke || '#f8fafc'}
                    strokeWidth={dn.style.strokeWidth || 2.5}
                    strokeDasharray={dashForStyle(dn.style.strokeStyle)}
                    strokeOpacity={dn.style.opacity ?? 1}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    markerEnd={isArrow ? 'url(#excali-arrow-purple)' : undefined}
                    style={{ pointerEvents: tool === 'eraser' ? 'stroke' : 'none', cursor: tool === 'eraser' ? 'cell' : 'default' }}
                    onPointerDown={(e) => {
                      if (tool === 'eraser') {
                        e.stopPropagation();
                        pushHistory(nodes);
                        setNodes((prev) => prev.filter((x) => x.id !== dn.id));
                        setDirty(true);
                      }
                    }}
                  />
                );
              })}

              {activeStroke && activeStroke.length > 0 && (
                <path
                  d={pointsToSmoothPath(activeStroke, 3000, 3000)}
                  fill="none"
                  stroke={defaultStroke}
                  strokeWidth={defaultStrokeWidth}
                  strokeDasharray={dashForStyle(defaultStrokeStyle)}
                  strokeOpacity={defaultOpacity}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {draftBox && (draftBox.type === 'line' || draftBox.type === 'connector') && (
                <line
                  x1={draftBox.x1 + 3000}
                  y1={draftBox.y1 + 3000}
                  x2={draftBox.x2 + 3000}
                  y2={draftBox.y2 + 3000}
                  stroke={defaultStroke}
                  strokeWidth={defaultStrokeWidth}
                  strokeDasharray={dashForStyle(defaultStrokeStyle)}
                  markerEnd={draftBox.type === 'connector' ? 'url(#excali-arrow-purple)' : undefined}
                />
              )}

              {lassoPts && lassoPts.length > 1 && (
                <path
                  d={`${pointsToSmoothPath(lassoPts, 3000, 3000)} Z`}
                  fill="rgba(139,92,246,0.12)"
                  stroke="#8b5cf6"
                  strokeWidth={1.8}
                  strokeDasharray="6 4"
                />
              )}
            </g>

            {laserTrail.length > 1 && (
              <path
                d={pointsToSmoothPath(laserTrail, 3000, 3000)}
                fill="none"
                stroke="#f43f5e"
                strokeWidth={3.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ filter: 'drop-shadow(0 0 8px rgba(244,63,94,0.85))' }}
              />
            )}
          </svg>

          {/* Draft Shape Preview */}
          {draftBox && draftBox.type !== 'line' && draftBox.type !== 'connector' && (
            <div
              style={{
                position: 'absolute',
                left: Math.min(draftBox.x1, draftBox.x2),
                top: Math.min(draftBox.y1, draftBox.y2),
                width: Math.max(4, Math.abs(draftBox.x2 - draftBox.x1)),
                height: Math.max(4, Math.abs(draftBox.y2 - draftBox.y1)),
                border: `1.5px dashed ${defaultStroke}`,
                borderRadius: draftBox.type === 'ellipse' ? '50%' : defaultEdgeStyle === 'rounded' ? 10 : 0,
                background: 'rgba(139,92,246,0.08)',
                pointerEvents: 'none',
                zIndex: 20,
              }}
            />
          )}

          {/* Shape / Sticky / Frame / Embed Nodes */}
          {shapeNodes.map((node) => {
            const isSel = selectedId === node.id || selectedIds.includes(node.id);
            const isEditing = editingId === node.id;
            const linked = node.linkedTask;
            const stroke = node.style.stroke || '#f8fafc';
            const sw = node.style.strokeWidth ?? 1.5;
            const bStyle = borderDashForCss(node.style.strokeStyle);
            const customKind = node.content.shapeKind as ShapeKind | undefined;
            const useSvgShape =
              node.type === 'diamond' ||
              (Boolean(customKind) &&
                !['rect', 'rounded_rect', 'square', 'ellipse', 'circle'].includes(customKind!));

            return (
              <div
                key={node.id}
                onPointerDown={(e) => handleNodePointerDown(e, node)}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (!linked && node.type !== 'image' && node.type !== 'embed') setEditingId(node.id);
                }}
                style={{
                  position: 'absolute',
                  left: node.x,
                  top: node.y,
                  width: node.w,
                  height: node.h,
                  zIndex: node.zIndex,
                  opacity: node.style.opacity ?? 1,
                  display: 'flex',
                  alignItems: node.type === 'shape' || node.type === 'ellipse' || node.type === 'diamond' ? 'center' : 'stretch',
                  justifyContent: node.type === 'shape' || node.type === 'ellipse' || node.type === 'diamond' ? 'center' : 'flex-start',
                  flexDirection: 'column',
                  padding: node.type === 'image' ? 4 : node.type === 'diamond' || useSvgShape ? 16 : 12,
                  color: 'var(--text)',
                  borderRadius:
                    node.type === 'ellipse'
                      ? '50%'
                      : node.type === 'text'
                        ? 4
                        : customKind === 'pill' || customKind === 'terminator'
                          ? 999
                          : node.style.edgeStyle === 'sharp' || customKind === 'rect' || customKind === 'square'
                            ? 2
                            : 10,
                  background: useSvgShape || node.type === 'text' ? 'transparent' : node.style.fill || '#111827',
                  border:
                    useSvgShape || node.type === 'text'
                      ? 'none'
                      : `${sw}px ${bStyle} ${stroke}`,
                  outline: isSel ? '2px solid #8b5cf6' : undefined,
                  outlineOffset: isSel ? 4 : undefined,
                  overflow: node.type === 'image' ? 'hidden' : 'visible',
                }}
              >
                {useSvgShape && (
                  <svg
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', filter: sketchy ? 'url(#excali-rough)' : undefined }}
                  >
                    {renderShapeSvgContent(
                      node.type === 'diamond' ? 'diamond' : customKind!,
                      stroke,
                      node.style.fill || 'transparent',
                      Math.max(1.8, sw),
                      dashForStyle(node.style.strokeStyle)
                    )}
                  </svg>
                )}

                {node.type === 'image' && node.content.src && (
                  <img
                    src={node.content.src}
                    alt={node.content.title || 'Canvas image'}
                    draggable={false}
                    style={{ width: '100%', height: '100%', objectFit: 'contain', borderRadius: 6, pointerEvents: 'none' }}
                  />
                )}

                {node.type === 'embed' && node.content.url && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, height: '100%', width: '100%' }}>
                    <Badge kind="purple">Web Embed</Badge>
                    <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text)' }}>{node.content.title || node.content.url}</div>
                    <a
                      href={node.content.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      onPointerDown={(e) => e.stopPropagation()}
                      style={{ fontSize: 11.5, color: 'var(--accent-2-text)', wordBreak: 'break-all', marginTop: 'auto' }}
                    >
                      {node.content.url}
                    </a>
                  </div>
                )}

                {node.type === 'frame' && (
                  <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    {isEditing ? (
                      <input
                        autoFocus
                        className="cmd-input"
                        style={{ fontSize: 12, fontWeight: 600 }}
                        value={node.content.text || ''}
                        onChange={(e) => updateNodeText(node.id, e.target.value)}
                        onBlur={() => setEditingId(null)}
                      />
                    ) : (
                      node.content.text || 'Section'
                    )}
                  </div>
                )}

                {node.type === 'live_task_embed' && linked ? (
                  'redacted' in linked ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <Badge kind="gray">Restricted</Badge>
                      <div className="small muted">Private project task</div>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, height: '100%', width: '100%' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                        <span className="mono muted">{linked.code}</span>
                        <Badge kind={linked.status === 'done' ? 'green' : 'purple'}>{linked.status}</Badge>
                      </div>
                      <div style={{ fontSize: 13.5, fontWeight: 600, lineHeight: 1.35 }}>{linked.title}</div>
                      <div className="small muted" style={{ marginTop: 'auto', display: 'flex', justifyContent: 'space-between' }}>
                        <span>{linked.assigneeName || 'Unassigned'}</span>
                        <span className="tabular">{linked.dueDate || '—'}</span>
                      </div>
                    </div>
                  )
                ) : node.type !== 'frame' && node.type !== 'image' && node.type !== 'embed' ? (
                  isEditing ? (
                    <textarea
                      autoFocus
                      value={node.content.text || ''}
                      onChange={(e) => updateNodeText(node.id, e.target.value)}
                      onBlur={() => setEditingId(null)}
                      style={{
                        width: '100%',
                        height: '100%',
                        background: 'transparent',
                        border: 'none',
                        outline: 'none',
                        color: 'var(--text)',
                        fontSize: node.type === 'text' ? 18 : 13.5,
                        fontWeight: node.type === 'text' ? 600 : 400,
                        textAlign: node.type === 'sticky' || node.type === 'text' ? 'left' : 'center',
                        resize: 'none',
                        position: 'relative',
                        zIndex: 2,
                      }}
                    />
                  ) : (
                    <div
                      style={{
                        whiteSpace: 'pre-wrap',
                        fontSize: node.type === 'text' ? 18 : 13.5,
                        fontWeight: node.type === 'text' ? 600 : 400,
                        textAlign: node.type === 'sticky' || node.type === 'text' ? 'left' : 'center',
                        lineHeight: 1.45,
                        position: 'relative',
                        zIndex: 2,
                      }}
                    >
                      {node.content.text || (node.type === 'text' ? 'Type text…' : node.type === 'sticky' ? 'Double-click' : '')}
                    </div>
                  )
                ) : null}

                {/* Corner Resize Handles */}
                {isSel && (['nw', 'ne', 'sw', 'se'] as ResizeCorner[]).map((c) => (
                  <span
                    key={c}
                    onPointerDown={(e) => handleResizePointerDown(e, node, c)}
                    style={{
                      position: 'absolute',
                      width: 10,
                      height: 10,
                      borderRadius: 2,
                      background: '#0b0e17',
                      border: '1.5px solid #8b5cf6',
                      top: c.includes('n') ? -9 : undefined,
                      bottom: c.includes('s') ? -9 : undefined,
                      left: c.includes('w') ? -9 : undefined,
                      right: c.includes('e') ? -9 : undefined,
                      cursor: c === 'nw' || c === 'se' ? 'nwse-resize' : 'nesw-resize',
                      zIndex: 30,
                    }}
                  />
                ))}
              </div>
            );
          })}
        </div>
      </div>

      {/* Convert to Task Modal */}
      <Modal
        open={convertOpen}
        title={selectedNode?.type === 'frame' ? 'Batch convert frame to tasks' : 'Convert to synced task'}
        onClose={() => setConvertOpen(false)}
        footer={
          <>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setConvertOpen(false)}>Cancel</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void convertSelected()} disabled={converting || !convProjectId}>
              {converting ? 'Converting…' : 'Convert & sync'}
            </button>
          </>
        }
      >
        {!data?.projects?.length ? (
          <div>
            <p className="muted">Create a project first to convert ideas into tasks.</p>
            <Link href="/projects" className="btn btn-primary btn-sm">Go to Projects</Link>
          </div>
        ) : (
          <div className="stack" style={{ gap: 12 }}>
            <div className="field" style={{ marginBottom: 0 }}>
              <label htmlFor="cv-proj">Target project</label>
              <select id="cv-proj" className="select" value={convProjectId} onChange={(e) => setConvProjectId(e.target.value)}>
                {data.projects.map((p) => <option key={p.id} value={p.id}>{p.keyPrefix} · {p.name}</option>)}
              </select>
            </div>
            <div className="form-row" style={{ marginBottom: 0 }}>
              <div className="field">
                <label htmlFor="cv-status">Status</label>
                <select id="cv-status" className="select" value={convStatus} onChange={(e) => setConvStatus(e.target.value as any)}>
                  <option value="backlog">Backlog</option>
                  <option value="todo">To Do</option>
                  <option value="in_progress">In Progress</option>
                  <option value="review">Review</option>
                  <option value="done">Done</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="cv-prio">Priority</label>
                <select id="cv-prio" className="select" value={convPriority} onChange={(e) => setConvPriority(e.target.value as any)}>
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
            </div>
            <div className="form-row" style={{ marginBottom: 0 }}>
              <div className="field">
                <label htmlFor="cv-assignee">Assignee</label>
                <select id="cv-assignee" className="select" value={convAssignee} onChange={(e) => setConvAssignee(e.target.value)}>
                  <option value="">Unassigned</option>
                  {(data.agents || []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor="cv-due">Due date</label>
                <input id="cv-due" className="input tabular" type="date" value={convDue} onChange={(e) => setConvDue(e.target.value)} />
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={deleteConfirm}
        title="Remove from canvas?"
        message={
          selectedNode?.linkedEntityType === 'task'
            ? 'This removes the synced card from the whiteboard only. The underlying project task will stay intact.'
            : 'Remove this item and any connected arrows from the board?'
        }
        confirmLabel="Remove"
        danger
        onConfirm={deleteSelectedNode}
        onCancel={() => setDeleteConfirm(false)}
      />

      <ConfirmDialog
        open={clearConfirm}
        title="Clear entire board?"
        message="This removes all items from the canvas. You can press Ctrl+Z to undo."
        confirmLabel="Clear board"
        danger
        onConfirm={clearBoard}
        onCancel={() => setClearConfirm(false)}
      />

      {/* Web Embed Modal */}
      <Modal
        open={embedModalOpen}
        title="Insert Web Embed"
        onClose={() => setEmbedModalOpen(false)}
        footer={
          <>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEmbedModalOpen(false)}>Cancel</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={insertWebEmbed} disabled={!embedUrl.trim()}>Insert embed</button>
          </>
        }
      >
        <div className="stack" style={{ gap: 12 }}>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="wb-embed-url">URL</label>
            <input id="wb-embed-url" className="input" placeholder="https://example.com" value={embedUrl} onChange={(e) => setEmbedUrl(e.target.value)} />
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="wb-embed-title">Title (optional)</label>
            <input id="wb-embed-title" className="input" placeholder="Design spec or dashboard" value={embedTitle} onChange={(e) => setEmbedTitle(e.target.value)} />
          </div>
        </div>
      </Modal>

      {/* Text to Diagram Modal */}
      <Modal
        open={textDiagOpen}
        title="Text to diagram (AI)"
        onClose={() => setTextDiagOpen(false)}
        footer={
          <>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setTextDiagOpen(false)}>Cancel</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={generateFromText}>Generate diagram</button>
          </>
        }
      >
        <div className="field" style={{ marginBottom: 0 }}>
          <label htmlFor="wb-text-diag">Describe steps separated by &quot;-&gt;&quot; or new lines</label>
          <textarea id="wb-text-diag" className="textarea" rows={5} value={textDiagInput} onChange={(e) => setTextDiagInput(e.target.value)} />
        </div>
      </Modal>

      {/* Mermaid to Excalidraw Modal */}
      <Modal
        open={mermaidOpen}
        title="Mermaid to Excalidraw"
        onClose={() => setMermaidOpen(false)}
        footer={
          <>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setMermaidOpen(false)}>Cancel</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={generateFromMermaid}>Import diagram</button>
          </>
        }
      >
        <div className="field" style={{ marginBottom: 0 }}>
          <label htmlFor="wb-mermaid">Paste Mermaid flowchart syntax</label>
          <textarea id="wb-mermaid" className="textarea mono" rows={6} value={mermaidInput} onChange={(e) => setMermaidInput(e.target.value)} />
        </div>
      </Modal>

      {/* Wireframe to Code Modal */}
      <Modal
        open={codeModalOpen}
        title="Wireframe to code (AI)"
        onClose={() => setCodeModalOpen(false)}
        footer={
          <>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setCodeModalOpen(false)}>Close</button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                void navigator.clipboard?.writeText(generatedCode);
                setNotice('Wireframe code copied to clipboard.');
              }}
            >
              Copy code
            </button>
          </>
        }
      >
        <pre className="mono" style={{ maxHeight: 340, overflow: 'auto', padding: 12, borderRadius: 8, border: '1px solid var(--line)', background: '#080B12', fontSize: 12, lineHeight: 1.5, color: 'var(--text-secondary)', margin: 0 }}>
          {generatedCode}
        </pre>
      </Modal>
    </div>
  );
}
