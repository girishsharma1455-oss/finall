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
      className="rte-btn"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      disabled={disabled}
      title={title || label}
      aria-pressed={active}
    >
      {label}
    </button>
  );
}

function Divider() {
  return <span className="rte-divider" aria-hidden="true" />;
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
          'min-height:360px;padding:20px 22px;outline:none;font-size:15px;line-height:1.65;color:var(--text);',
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
    <div className="rte-shell">
      <div className="rte-toolbar" role="toolbar" aria-label="Formatting">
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
          color: var(--text-soft);
          pointer-events: none;
          height: 0;
        }
        .rte-editor-surface .tiptap :first-child { margin-top: 0; }
        .rte-editor-surface .tiptap :last-child { margin-bottom: 0; }
        .rte-editor-surface .tiptap h1 { font-size: 1.7em; margin: 0.9em 0 0.4em; line-height: 1.2; letter-spacing: -0.025em; }
        .rte-editor-surface .tiptap h2 { font-size: 1.35em; margin: 0.85em 0 0.35em; line-height: 1.25; letter-spacing: -0.02em; }
        .rte-editor-surface .tiptap h3 { font-size: 1.12em; margin: 0.8em 0 0.3em; line-height: 1.35; letter-spacing: -0.015em; }
        .rte-editor-surface .tiptap p { margin: 0.65em 0; }
        .rte-editor-surface .tiptap ul,
        .rte-editor-surface .tiptap ol { padding-left: 1.4em; margin: 0.65em 0; }
        .rte-editor-surface .tiptap blockquote {
          border-left: 3px solid var(--line-dark);
          margin: 0.8em 0;
          padding-left: 14px;
          color: var(--text-muted);
        }
        .rte-editor-surface .tiptap pre {
          background: var(--bg-sidebar);
          color: var(--text-inverse);
          padding: 14px 16px;
          border-radius: var(--radius-sm);
          overflow-x: auto;
          margin: 0.85em 0;
          font-family: var(--mono);
          font-size: 13px;
          line-height: 1.6;
        }
        .rte-editor-surface .tiptap code {
          background: var(--bg-subtle);
          padding: 1px 5px;
          border-radius: 4px;
          font-family: var(--mono);
          font-size: 0.9em;
        }
        .rte-editor-surface .tiptap pre code { background: transparent; padding: 0; color: inherit; }
        .rte-editor-surface .tiptap a { color: var(--brand); text-decoration: underline; text-underline-offset: 2px; }
        .rte-editor-surface .tiptap table {
          border-collapse: collapse;
          margin: 0.85em 0;
          width: 100%;
          table-layout: fixed;
          overflow: hidden;
        }
        .rte-editor-surface .tiptap th,
        .rte-editor-surface .tiptap td {
          border: 1px solid var(--line-dark);
          padding: 8px 10px;
          vertical-align: top;
          min-width: 60px;
          position: relative;
        }
        .rte-editor-surface .tiptap th {
          background: var(--bg);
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
          background-color: var(--brand-border);
          pointer-events: none;
        }
        .rte-editor-surface .tiptap.resize-cursor { cursor: col-resize; }
        .rte-editor-surface .tiptap mark { background: rgba(245, 158, 11, 0.28); color: #fef3c7; padding: 0 3px; border-radius: 3px; }
      `}</style>
    </div>
  );
}
