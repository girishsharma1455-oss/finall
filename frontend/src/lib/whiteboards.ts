export type WhiteboardTemplate = 'blank' | 'retro' | 'journey' | 'architecture';
export type WhiteboardNodeType =
  | 'sticky'
  | 'text'
  | 'shape'
  | 'ellipse'
  | 'diamond'
  | 'line'
  | 'frame'
  | 'connector'
  | 'live_task_embed'
  | 'draw'
  | 'image'
  | 'embed';

export type WhiteboardSummary = {
  id: string;
  title: string;
  projectId: string | null;
  template: WhiteboardTemplate;
  boardVersion: number;
  nodeCount: number;
  createdAt: string;
  updatedAt: string;
};

export type LinkedTaskPreview =
  | { id: string; redacted: true }
  | {
      id: string;
      redacted?: false;
      code: string;
      title: string;
      status: string;
      priority: string;
      dueDate: string | null;
      assigneeName: string | null;
      projectId: string;
    };

export type WhiteboardNodeStyle = {
  fill?: string;
  stroke?: string;
  textColor?: string;
  strokeWidth?: number;
  strokeStyle?: 'solid' | 'dashed' | 'dotted';
  edgeStyle?: 'sharp' | 'rounded';
  opacity?: number;
};

export type WhiteboardNodeItem = {
  id: string;
  boardId: string;
  type: WhiteboardNodeType;
  frameId: string | null;
  x: number;
  y: number;
  w: number;
  h: number;
  zIndex: number;
  rotation: number;
  content: {
    text?: string;
    points?: { x: number; y: number }[];
    shapeKind?: string;
    pathData?: string;
    src?: string;
    url?: string;
    title?: string;
  };
  style: WhiteboardNodeStyle;
  connector: { fromNodeId: string; toNodeId: string; x1?: number; y1?: number; x2?: number; y2?: number } | null;
  linkedEntityType: string | null;
  linkedEntityId: string | null;
  syncMode: 'live' | 'snapshot' | 'reference_only';
  linkedTask: LinkedTaskPreview | null;
};

export type WhiteboardDetailResponse = {
  board: {
    id: string;
    title: string;
    projectId: string | null;
    template: WhiteboardTemplate;
    boardVersion: number;
    createdAt: string;
    updatedAt: string;
  };
  nodes: WhiteboardNodeItem[];
  projects: { id: string; keyPrefix: string; name: string }[];
  agents: { id: string; name: string; email: string; role: string }[];
};

export const WHITEBOARD_TEMPLATES: {
  key: WhiteboardTemplate;
  label: string;
  description: string;
}[] = [
  { key: 'blank', label: 'Blank Canvas', description: 'Open Excalidraw-style space for freeform drawing.' },
  { key: 'retro', label: 'Sprint Retrospective', description: 'Went Well, To Improve, and Action Items frames.' },
  { key: 'journey', label: 'User Journey & Flow', description: '5 horizontal stages from Discover to Retain.' },
  { key: 'architecture', label: 'System Architecture', description: 'Client, API Gateway, and Database starter diagram.' },
];

export const STROKE_COLORS = ['#f8fafc', '#c4b5fd', '#22d3ee', '#4ade80', '#fbbf24', '#f87171'];

export const FILL_COLORS = [
  { label: 'None', value: 'transparent' },
  { label: 'Violet', value: 'rgba(139,92,246,0.18)' },
  { label: 'Cyan', value: 'rgba(6,182,212,0.18)' },
  { label: 'Emerald', value: 'rgba(34,197,94,0.18)' },
  { label: 'Amber', value: 'rgba(245,158,11,0.18)' },
  { label: 'Slate', value: '#161f2e' },
];

export const STICKY_COLORS: { label: string; fill: string; stroke: string }[] = [
  { label: 'Violet', fill: '#1e1b4b', stroke: '#8b5cf6' },
  { label: 'Cyan', fill: '#132433', stroke: '#06b6d4' },
  { label: 'Emerald', fill: '#112a22', stroke: '#22c55e' },
  { label: 'Amber', fill: '#2b2211', stroke: '#f59e0b' },
  { label: 'Rose', fill: '#2c151d', stroke: '#ef4444' },
  { label: 'Slate', fill: '#161f2e', stroke: '#475569' },
];
