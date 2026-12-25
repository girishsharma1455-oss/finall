'use client';

import { useCallback } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import Link from '@tiptap/extension-link';
import TextAlign from '@tiptap/extension-text-align';
import Highlight from '@tiptap/extension-highlight';
import Placeholder from '@tiptap/extension-placeholder';
import { Table } from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableHeader from '@tiptap/extension-table-header';
import TableCell from '@tiptap/extension-table-cell';

export type RichTextEditorProps = {
  content: string; // JSON string of TipTap doc JSON, or empty
  onChange: (json: string) => void; // called with JSON.stringify(editor.getJSON())
};

const DEFAULT_DOC = { type: 'doc', content: [{ type: 'paragraph' }] } as const;

function parseContent(content: string): Record<string, unknown> {
  if (!content || !content.trim()) return DEFAULT_DOC as unknown as Record<string, unknown>;
  try {
    const parsed = JSON.parse(content);
    if (parsed && typeof parsed === 'object' && parsed.type === 'doc') {
      return parsed as Record<string, unknown>;
    }
    return DEFAULT_DOC as unknown as Record<string, unknown>;
  } catch {
    return DEFAULT_DOC as unknown as Record<string, unknown>;
  }
}

type BtnProps = {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  title?: string;
};

function ToolbarButton({ label, active, disabled, onClick, title }: BtnProps) {
  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      disabled={disabled}
      title={title || label}
      aria-pressed={active}
      style={{
        padding: '4px 8px',
        fontSize: 12,
        lineHeight: 1.4,
        border: '1px solid #d6d9de',
        borderRadius: 4,
        background: active ? '#1f2937' : '#fff',
        color: active ? '#fff' : '#1f2937',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.45 : 1,
        fontWeight: active ? 600 : 400,
        minWidth: 28,
      }}
    >
      {label}
    </button>
  );
}

function Divider() {
  return <span style={{ width: 1, alignSelf: 'stretch', background: '#e5e7eb', margin: '0 2px' }} />;
}

export default function RichTextEditor(props: RichTextEditorProps): JSX.Element {
  const { content, onChange } = props;

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit,
      Underline,
      Link.configure({
        openOnClick: false,
        autolink: true,
        defaultProtocol: 'https',
        HTMLAttributes: { rel: 'noopener noreferrer nofollow' },
      }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Highlight,
      Placeholder.configure({ placeholder: 'Start writing...' }),
      Table.configure({ resizable: true }),
      TableRow,
      TableHeader,
      TableCell,
    ],
    content: parseContent(content),
    onUpdate: ({ editor: ed }) => {
      onChange(JSON.stringify(ed.getJSON()));
    },
    editorProps: {
      attributes: {
        style:
          'min-height:320px;padding:16px;outline:none;font-size:14px;line-height:1.7;color:#111827;',
      },
    },
  });

  const setLink = useCallback(() => {
    if (!editor) return;
    const previousUrl = editor.getAttributes('link').href as string | undefined;
    const url = window.prompt('Enter URL', previousUrl || 'https://');
    if (url === null) return;
    const trimmed = url.trim();
    if (trimmed === '') {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      return;
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href: trimmed }).run();
  }, [editor]);

  const insertTable = useCallback(() => {
    if (!editor) return;
    editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
  }, [editor]);

  const isActive = (name: string, attrs?: Record<string, unknown>) => !!editor?.isActive(name, attrs);
  const can = (fn: (e: NonNullable<typeof editor>) => boolean) => (editor ? fn(editor) : false);

  return (
    <div
      style={{
        border: '1px solid #d6d9de',
        borderRadius: 8,
        background: '#fff',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 4,
          padding: '8px 10px',
          borderBottom: '1px solid #e5e7eb',
          background: '#f9fafb',
          alignItems: 'center',
        }}
      >
        <ToolbarButton label="B" title="Bold" active={isActive('bold')} disabled={!can((e) => e.can().chain().focus().toggleBold().run())} onClick={() => editor?.chain().focus().toggleBold().run()} />
        <ToolbarButton label="I" title="Italic" active={isActive('italic')} disabled={!can((e) => e.can().chain().focus().toggleItalic().run())} onClick={() => editor?.chain().focus().toggleItalic().run()} />
        <ToolbarButton label="U" title="Underline" active={isActive('underline')} disabled={!can((e) => e.can().chain().focus().toggleUnderline().run())} onClick={() => editor?.chain().focus().toggleUnderline().run()} />
        <ToolbarButton label="S" title="Strikethrough" active={isActive('strike')} disabled={!can((e) => e.can().chain().focus().toggleStrike().run())} onClick={() => editor?.chain().focus().toggleStrike().run()} />
        <Divider />
        <ToolbarButton label="H1" title="Heading 1" active={isActive('heading', { level: 1 })} onClick={() => editor?.chain().focus().toggleHeading({ level: 1 }).run()} />
        <ToolbarButton label="H2" title="Heading 2" active={isActive('heading', { level: 2 })} onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()} />
        <ToolbarButton label="H3" title="Heading 3" active={isActive('heading', { level: 3 })} onClick={() => editor?.chain().focus().toggleHeading({ level: 3 }).run()} />
        <ToolbarButton label="P" title="Paragraph" active={isActive('paragraph')} onClick={() => editor?.chain().focus().setParagraph().run()} />
        <Divider />
        <ToolbarButton label="• List" title="Bullet list" active={isActive('bulletList')} onClick={() => editor?.chain().focus().toggleBulletList().run()} />
        <ToolbarButton label="1. List" title="Ordered list" active={isActive('orderedList')} onClick={() => editor?.chain().focus().toggleOrderedList().run()} />
        <ToolbarButton label="❝" title="Blockquote" active={isActive('blockquote')} onClick={() => editor?.chain().focus().toggleBlockquote().run()} />
        <ToolbarButton label="</>" title="Code block" active={isActive('codeBlock')} onClick={() => editor?.chain().focus().toggleCodeBlock().run()} />
        <Divider />
        <ToolbarButton label="Link" title="Add/edit link" active={isActive('link')} onClick={setLink} />
        <ToolbarButton label="Table" title="Insert 3x3 table" onClick={insertTable} />
        <Divider />
        <ToolbarButton label="Undo" title="Undo" disabled={!can((e) => e.can().chain().focus().undo().run())} onClick={() => editor?.chain().focus().undo().run()} />
        <ToolbarButton label="Redo" title="Redo" disabled={!can((e) => e.can().chain().focus().redo().run())} onClick={() => editor?.chain().focus().redo().run()} />
      </div>

      <div className="rte-editor-surface">
        <EditorContent editor={editor} />
      </div>

      <style>{`
        .rte-editor-surface .tiptap p.is-editor-empty:first-child::before {
          content: attr(data-placeholder);
          float: left;
          color: #9ca3af;
          pointer-events: none;
          height: 0;
        }
        .rte-editor-surface .tiptap :first-child { margin-top: 0; }
        .rte-editor-surface .tiptap :last-child { margin-bottom: 0; }
        .rte-editor-surface .tiptap h1 { font-size: 1.75em; margin: 0.8em 0 0.4em; line-height: 1.25; }
        .rte-editor-surface .tiptap h2 { font-size: 1.4em; margin: 0.8em 0 0.4em; line-height: 1.3; }
        .rte-editor-surface .tiptap h3 { font-size: 1.15em; margin: 0.8em 0 0.4em; line-height: 1.35; }
        .rte-editor-surface .tiptap p { margin: 0.65em 0; }
        .rte-editor-surface .tiptap ul,
        .rte-editor-surface .tiptap ol { padding-left: 1.4em; margin: 0.65em 0; }
        .rte-editor-surface .tiptap blockquote {
          border-left: 3px solid #d1d5db;
          margin: 0.8em 0;
          padding-left: 12px;
          color: #4b5563;
        }
        .rte-editor-surface .tiptap pre {
          background: #111827;
          color: #f3f4f6;
          padding: 12px 14px;
          border-radius: 6px;
          overflow-x: auto;
          margin: 0.8em 0;
          font-size: 13px;
          line-height: 1.6;
        }
        .rte-editor-surface .tiptap code {
          background: #f3f4f6;
          padding: 1px 4px;
          border-radius: 4px;
          font-size: 0.92em;
        }
        .rte-editor-surface .tiptap pre code { background: transparent; padding: 0; color: inherit; }
        .rte-editor-surface .tiptap a { color: #2563eb; text-decoration: underline; }
        .rte-editor-surface .tiptap table {
          border-collapse: collapse;
          margin: 0.8em 0;
          width: 100%;
          table-layout: fixed;
          overflow: hidden;
        }
        .rte-editor-surface .tiptap th,
        .rte-editor-surface .tiptap td {
          border: 1px solid #d1d5db;
          padding: 6px 8px;
          vertical-align: top;
          min-width: 60px;
          position: relative;
        }
        .rte-editor-surface .tiptap th {
          background: #f3f4f6;
          font-weight: 600;
          text-align: left;
        }
        .rte-editor-surface .tiptap .selectedCell:after {
          content: '';
          position: absolute;
          left: 0; right: 0; top: 0; bottom: 0;
          background: rgba(37, 99, 235, 0.08);
          pointer-events: none;
        }
        .rte-editor-surface .tiptap .column-resize-handle {
          position: absolute;
          right: -2px;
          top: 0;
          bottom: -2px;
          width: 4px;
          background-color: #93c5fd;
          pointer-events: none;
        }
        .rte-editor-surface .tiptap.resize-cursor { cursor: col-resize; }
        .rte-editor-surface .tiptap mark { background: #fef08a; padding: 0 1px; }
      `}</style>
    </div>
  );
}
