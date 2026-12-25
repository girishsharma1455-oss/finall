'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import type { WorkbookInstance } from '@fortune-sheet/react';
import type { Cell, CellMatrix, CellWithRowAndCol, Sheet } from '@fortune-sheet/core';
import '@fortune-sheet/react/dist/index.css';

export type SpreadsheetEditorProps = {
  content: string; // JSON string of Sheet[] or empty
  onChange: (json: string) => void; // JSON string of normalized Sheet[]
};

const DEFAULT_SHEET: Sheet = {
  name: 'Sheet1',
  id: 'sheet-1',
  order: 0,
  status: 1,
  row: 50,
  column: 26,
  celldata: [],
  config: {},
};

function cloneDefaultSheet(): Sheet {
  return {
    name: DEFAULT_SHEET.name,
    id: DEFAULT_SHEET.id,
    order: DEFAULT_SHEET.order,
    status: DEFAULT_SHEET.status,
    row: DEFAULT_SHEET.row,
    column: DEFAULT_SHEET.column,
    celldata: [],
    config: {},
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyCell(cell: Cell | null | undefined): cell is Cell {
  if (!cell || typeof cell !== 'object') return false;
  const record = cell as Record<string, unknown>;
  const v = record.v;
  const m = record.m;
  const hasValue =
    (v !== null && v !== undefined && v !== '') ||
    (m !== null && m !== undefined && m !== '');
  if (hasValue) return true;
  const f = record.f;
  if (f !== null && f !== undefined && f !== '') return true;
  // Preserve cells that carry formatting/structural metadata (bg, fc, ct, mc, etc.).
  for (const key of Object.keys(record)) {
    if (key === 'v' || key === 'm' || key === 'f') continue;
    const val = record[key];
    if (val !== undefined && val !== null) return true;
  }
  return false;
}

function toCellMatrix(value: unknown): CellMatrix | undefined {
  if (!Array.isArray(value)) return undefined;
  // Treat as a matrix when it looks like rows (arrays). Empty array is valid.
  if (value.length === 0) return [] as unknown as CellMatrix;
  const first = value[0];
  if (Array.isArray(first) || first === null) {
    return value as CellMatrix;
  }
  return undefined;
}

function toCelldata(value: unknown): CellWithRowAndCol[] | undefined {
  if (!Array.isArray(value)) return undefined;
  if (value.length === 0) return [];
  const first = value[0];
  if (isRecord(first) && typeof first.r === 'number' && typeof first.c === 'number') {
    return value as CellWithRowAndCol[];
  }
  return undefined;
}

function normalizeSheet(input: unknown, index: number): Sheet {
  const raw = isRecord(input) ? (input as unknown as Sheet) : ({} as Sheet);
  const data = toCellMatrix((raw as unknown as Record<string, unknown>).data);
  const existingCelldata = toCelldata((raw as unknown as Record<string, unknown>).celldata);

  let celldata: CellWithRowAndCol[] = [];

  const fromData: CellWithRowAndCol[] = [];
  if (data) {
    // Data matrix is the most faithful representation of current cell state.
    for (let r = 0; r < data.length; r += 1) {
      const row = data[r] as Array<Cell | null> | null | undefined;
      if (!Array.isArray(row)) continue;
      for (let c = 0; c < row.length; c += 1) {
        const cell = row[c] as Cell | null | undefined;
        if (isNonEmptyCell(cell)) {
          fromData.push({ r, c, v: { ...(cell as Cell) } });
        }
      }
    }
  }

  const fromCelldata: CellWithRowAndCol[] = [];
  if (existingCelldata) {
    for (const item of existingCelldata) {
      if (!item || typeof item.r !== 'number' || typeof item.c !== 'number') continue;
      const cell = item.v as Cell | null | undefined;
      if (isNonEmptyCell(cell)) {
        fromCelldata.push({ r: item.r, c: item.c, v: { ...(cell as Cell) } });
      }
    }
  }

  // Prefer data matrix when it has content. If data matrix is empty but celldata
  // has content (common when loading saved celldata-only sheets), keep celldata.
  if (fromData.length > 0) {
    celldata = fromData;
  } else if (fromCelldata.length > 0) {
    celldata = fromCelldata;
  }

  // Preserve all sheet properties; normalize celldata as the canonical cell store.
  // Exclude data/celldata from rest so we can set them deterministically.
  const {
    name,
    id,
    order,
    status,
    row,
    column,
    data: _data,
    celldata: _celldata,
    ...rest
  } = raw as Sheet & Record<string, unknown>;
  void _data;
  void _celldata;

  const normalized: Sheet = {
    ...rest,
    name: typeof name === 'string' && name ? name : `Sheet${index + 1}`,
    id: typeof id === 'string' && id ? id : `sheet-${index + 1}`,
    order: typeof order === 'number' ? order : index,
    status: typeof status === 'number' ? status : index === 0 ? 1 : 0,
    row: typeof row === 'number' && row > 0 ? row : 50,
    column: typeof column === 'number' && column > 0 ? column : 26,
    celldata,
  };

  // Ensure config exists (contract default includes config: {}).
  if (!isRecord((normalized as unknown as Record<string, unknown>).config)) {
    (normalized as unknown as Record<string, unknown>).config = {};
  }

  // celldata is the canonical saved form (data matrix omitted to avoid staleness/bloat).
  return normalized;
}

function normalizeSheets(input: unknown): Sheet[] {
  if (!Array.isArray(input) || input.length === 0) {
    return [cloneDefaultSheet()];
  }
  const sheets = input.map((sheet, index) => normalizeSheet(sheet, index));
  return sheets.length > 0 ? sheets : [cloneDefaultSheet()];
}

function parseContent(content: string): Sheet[] {
  if (!content || !content.trim()) return [cloneDefaultSheet()];
  try {
    const parsed = JSON.parse(content);
    return normalizeSheets(parsed);
  } catch {
    return [cloneDefaultSheet()];
  }
}

function stableStringify(value: unknown): string {
  return JSON.stringify(value, (_key, v) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const obj = v as Record<string, unknown>;
      const sorted: Record<string, unknown> = {};
      for (const k of Object.keys(obj).sort()) sorted[k] = obj[k];
      return sorted;
    }
    return v;
  });
}

function serializeSheets(input: unknown): string {
  return stableStringify(normalizeSheets(input));
}

// Load Workbook client-side only (it depends on browser APIs).
const Workbook = dynamic(
  () => import('@fortune-sheet/react').then((mod) => mod.Workbook),
  { ssr: false, loading: () => <div style={{ padding: 16, color: '#6b7280' }}>Loading spreadsheet...</div> }
);

export default function SpreadsheetEditor(props: SpreadsheetEditorProps): JSX.Element {
  const { content, onChange } = props;
  const workbookRef = useRef<WorkbookInstance | null>(null);
  const lastEmittedRef = useRef<string | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const hydratingRef = useRef(true);
  const initialContentRef = useRef(content);

  const [workbookKey, setWorkbookKey] = useState(0);
  const [sheets, setSheets] = useState<Sheet[]>(() => {
    const initial = parseContent(content);
    // Prime last-emitted so a mount-time onChange echo does not loop back up.
    lastEmittedRef.current = serializeSheets(initial);
    return initial;
  });

  useEffect(() => {
    // Ignore Workbook's initial mount onChange emissions, which may differ in shape
    // from our saved celldata and would overwrite real content.
    hydratingRef.current = true;
    const t = window.setTimeout(() => {
      hydratingRef.current = false;
    }, 3000);
    return () => window.clearTimeout(t);
  }, [workbookKey]);

  useEffect(() => {
    // Only resync when the prop reflects an external change (e.g. reload/conflict resolution),
    // not our own emitted serialized state.
    if (content === lastEmittedRef.current) return; // fast path: our own echo
    const incomingNormalized = serializeSheets(parseContent(content));
    if (incomingNormalized === lastEmittedRef.current) return; // semantic match (key order / matrix form)
    // Genuine external change.
    const next = parseContent(content);
    lastEmittedRef.current = incomingNormalized;
    initialContentRef.current = content;
    setSheets(next);
    setWorkbookKey((k) => k + 1);
  }, [content]);

  const emitSheets = useCallback((source: unknown) => {
    const normalized = normalizeSheets(source);
    const json = stableStringify(normalized);
    if (json === lastEmittedRef.current) return;
    lastEmittedRef.current = json;
    onChangeRef.current(json);
  }, []);

  const handleChange = useCallback(
    (data: Sheet[]) => {
      // Skip FortuneSheet's initialization emissions so we don't overwrite
      // persisted content before the user makes a real edit.
      if (hydratingRef.current) return;
      // Prefer the workbook instance as source of truth; it exposes complete sheet state.
      const source =
        workbookRef.current && typeof workbookRef.current.getAllSheets === 'function'
          ? workbookRef.current.getAllSheets()
          : data;
      emitSheets(source);
    },
    [emitSheets]
  );

  return (
    <div
      className="spreadsheet-editor"
      style={{ width: '100%', height: 600, minHeight: 400 }}
      data-testid="spreadsheet-editor"
    >
      <Workbook
        key={workbookKey}
        ref={workbookRef}
        data={sheets}
        onChange={handleChange}
      />
    </div>
  );
}
