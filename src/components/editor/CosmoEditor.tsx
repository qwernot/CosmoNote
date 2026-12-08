import React, { useState, useEffect, useRef, useCallback, useMemo, useDeferredValue } from 'react';
import { NoteDetail, NoteMeta } from '../../lib/types';
import { api, noteCache, tokenStorage } from '../../lib/api';
import { renderMarkdown } from '../../lib/markdown';
import { TableOfContents } from './TableOfContents';
import { ImageLightbox } from '../ui/ImageLightbox';
import { 
  Share2, ListFilter, Columns, Eye, Edit3, 
  Bold, Italic, Strikethrough, Code, Quote, List, 
  CheckSquare, Table, Heading1, Heading2, 
  Sigma, Info, Download, Shield, Globe, Menu, ImagePlus, Loader2
} from 'lucide-react';

interface CosmoEditorProps {
  noteId: string;
  onNoteUpdated: (updated: Partial<NoteMeta>) => void;
  onOpenShare: (note: NoteMeta) => void;
  onToggleMobileSidebar?: () => void;
}

export const CosmoEditor: React.FC<CosmoEditorProps> = ({
  noteId,
  onNoteUpdated,
  onOpenShare,
  onToggleMobileSidebar,
}) => {
  const [note, setNote] = useState<NoteDetail | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [icon, setIcon] = useState('📄');
  const [mode, setMode] = useState<'edit' | 'split' | 'preview'>('split');
  const [showToc, setShowToc] = useState(false);
  const [showIconPicker, setShowIconPicker] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'synced' | 'saving' | 'dirty'>('synced');
  const [loading, setLoading] = useState(true);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [lightboxImg, setLightboxImg] = useState<{ src: string; alt?: string } | null>(null);

  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirtyRef = useRef(false);
  const pendingSaveRef = useRef<{ noteId: string; title: string; content: string; icon: string } | null>(null);

  // Defer heavy Markdown + highlight.js rendering so typing in textarea stays 60fps instant
  const deferredContent = useDeferredValue(content);
  const renderedHtml = useMemo(
    () => ({ __html: renderMarkdown(deferredContent) }),
    [deferredContent]
  );

  const emojiList = ['📄', '🪐', '⚡', '💡', '🌌', '🚀', '🎯', '🔮', '✨', '🧠', '📘', '🎨', '💼', '🔬', '🌲', '📁'];

  // Handle responsive default mode
  useEffect(() => {
    if (window.innerWidth < 768) {
      setMode('edit');
    }
  }, []);

  // Load Note (Stale-While-Revalidate via noteCache for instant 0ms switching)
  useEffect(() => {
    let isCurrent = true;
    dirtyRef.current = false;
    setShowIconPicker(false);
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }

    const cached = noteCache.get(noteId);
    if (cached) {
      setNote(cached);
      setTitle(cached.title);
      setContent(cached.content);
      setIcon(cached.icon || '📄');
      setSaveStatus('synced');
      setLoading(false);
      if (!cached.title && !cached.content) {
        requestAnimationFrame(() => titleInputRef.current?.focus());
      }
    } else {
      setLoading(true);
    }

    const fetchNote = async () => {
      try {
        const data = await api.notes.get(noteId);
        noteCache.set(noteId, data);
        if (isCurrent && !dirtyRef.current) {
          setNote(data);
          setTitle(data.title);
          setContent(data.content);
          setIcon(data.icon || '📄');
          setSaveStatus('synced');
        }
      } catch (err) {
        console.error('Failed to load note:', err);
      } finally {
        if (isCurrent) setLoading(false);
      }
    };

    fetchNote();
    return () => {
      isCurrent = false;
      // Flush any pending unsaved edit for the note being left
      if (saveTimeoutRef.current && pendingSaveRef.current) {
        clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = null;
        const p = pendingSaveRef.current;
        pendingSaveRef.current = null;
        const cachedOld = noteCache.get(p.noteId);
        if (cachedOld) {
          noteCache.set(p.noteId, { ...cachedOld, title: p.title, content: p.content, icon: p.icon });
        }
        api.notes.update(p.noteId, { title: p.title, content: p.content, icon: p.icon }).catch(() => {});
      }
    };
  }, [noteId]);

  // Debounced Auto-save
  const persistChanges = useCallback(
    async (newTitle: string, newContent: string, newIcon: string) => {
      pendingSaveRef.current = null;
      setSaveStatus('saving');
      try {
        const updated = await api.notes.update(noteId, {
          title: newTitle,
          content: newContent,
          icon: newIcon,
        });

        dirtyRef.current = false;
        setNote((prev) => {
          const merged = prev
            ? { ...prev, ...updated, title: updated.title ?? newTitle, content: newContent, icon: updated.icon ?? newIcon }
            : prev;
          if (merged) noteCache.set(noteId, merged);
          return merged;
        });
        setSaveStatus('synced');
        onNoteUpdated({
          id: noteId,
          title: updated.title ?? newTitle,
          icon: updated.icon ?? newIcon,
          updated_at: updated.updated_at,
        });
      } catch (err) {
        console.error('Failed to save note:', err);
        setSaveStatus('dirty');
      }
    },
    [noteId, onNoteUpdated]
  );

  const triggerAutoSave = useCallback((newTitle: string, newContent: string, newIcon: string) => {
    dirtyRef.current = true;
    pendingSaveRef.current = { noteId, title: newTitle, content: newContent, icon: newIcon };
    setSaveStatus('dirty');
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    saveTimeoutRef.current = setTimeout(() => {
      persistChanges(newTitle, newContent, newIcon);
    }, 800);
  }, [noteId, persistChanges]);

  const handleTitleChange = (val: string) => {
    setTitle(val);
    triggerAutoSave(val, content, icon);
  };

  const handleContentChange = (val: string) => {
    setContent(val);
    triggerAutoSave(title, val, icon);
  };

  const handleIconSelect = (selectedIcon: string) => {
    setIcon(selectedIcon);
    setShowIconPicker(false);
    triggerAutoSave(title, content, selectedIcon);
  };

  // Keyboard shortcut: Cmd+S / Ctrl+S + beforeunload keepalive flush
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
        persistChanges(title, content, icon);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [title, content, icon, persistChanges]);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current && pendingSaveRef.current) {
        const p = pendingSaveRef.current;
        const token = tokenStorage.get();
        try {
          fetch(`/api/notes/${p.noteId}`, {
            method: 'PUT',
            keepalive: true,
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({ title: p.title, content: p.content, icon: p.icon }),
          });
        } catch {
          // ignore
        }
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, []);

  // Tab / Shift+Tab indentation in Markdown textarea
  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Tab') return;
    e.preventDefault();
    const textarea = e.currentTarget;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const val = textarea.value;

    if (e.shiftKey) {
      // Unindent current line by up to 2 spaces
      const lineStart = val.lastIndexOf('\n', start - 1) + 1;
      const linePrefix = val.substring(lineStart, lineStart + 2);
      const removeCount = linePrefix === '  ' ? 2 : linePrefix.startsWith(' ') || linePrefix.startsWith('\t') ? 1 : 0;
      if (removeCount > 0) {
        const nextVal = val.substring(0, lineStart) + val.substring(lineStart + removeCount);
        setContent(nextVal);
        triggerAutoSave(title, nextVal, icon);
        requestAnimationFrame(() => {
          textarea.selectionStart = Math.max(lineStart, start - removeCount);
          textarea.selectionEnd = Math.max(lineStart, end - removeCount);
        });
      }
    } else {
      const nextVal = val.substring(0, start) + '  ' + val.substring(end);
      setContent(nextVal);
      triggerAutoSave(title, nextVal, icon);
      requestAnimationFrame(() => {
        textarea.selectionStart = textarea.selectionEnd = start + 2;
      });
    }
  };

  const handlePreviewClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.tagName === 'IMG') {
      const img = target as HTMLImageElement;
      if (img.src) {
        setLightboxImg({ src: img.src, alt: img.alt });
      }
    }
  };

  // Quick insertion helpers for Markdown
  const insertText = (before: string, after: string = '') => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const previous = textarea.value;
    const selected = previous.substring(start, end);
    const replacement = `${before}${selected || '内容'}${after}`;

    const newContent = previous.substring(0, start) + replacement + previous.substring(end);
    setContent(newContent);
    triggerAutoSave(title, newContent, icon);

    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + before.length, start + before.length + (selected ? selected.length : 2));
    }, 10);
  };

  // Image upload helper (used by toolbar button, Ctrl+V paste, and drag-and-drop)
  const uploadAndInsertImages = async (files: File[]) => {
    const imageFiles = files.filter((f) => f.type.startsWith('image/'));
    if (imageFiles.length === 0) return;

    const textarea = textareaRef.current;
    const start = textarea ? textarea.selectionStart : content.length;
    const end = textarea ? textarea.selectionEnd : content.length;

    setUploadingImage(true);
    let currentText = content;
    let insertPos = start;

    try {
      for (const file of imageFiles) {
        const altName = (file.name || 'image').replace(/\.[^/.]+$/, '');
        const placeholder = `![上传中 ${altName}...]()`;
        const before = currentText.substring(0, insertPos);
        const after = currentText.substring(insertPos === start ? end : insertPos);
        const needPrefix = before && !before.endsWith('\n') ? '\n' : '';
        const inserted = `${needPrefix}${placeholder}\n`;
        currentText = before + inserted + after;
        setContent(currentText);

        try {
          const res = await api.images.upload(file);
          const finalTag = `![${altName}](${res.url})`;
          currentText = currentText.replace(placeholder, finalTag);
          insertPos = before.length + needPrefix.length + finalTag.length + 1;
          setContent(currentText);
          triggerAutoSave(title, currentText, icon);
        } catch (err: any) {
          currentText = currentText.replace(inserted, '');
          setContent(currentText);
          alert(`图片上传失败：${err?.message || '请检查图片大小或网络'}`);
        }
      }
    } finally {
      setUploadingImage(false);
    }
  };

  // Support Ctrl+V / Cmd+V pasting images directly without interfering with normal text Ctrl+V
  const handleTextareaPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;

    const imageFiles: File[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) imageFiles.push(file);
      }
    }

    if (imageFiles.length > 0) {
      e.preventDefault();
      uploadAndInsertImages(imageFiles);
    }
  };

  // Support dragging & dropping images directly onto editor
  const handleTextareaDrop = (e: React.DragEvent<HTMLTextAreaElement>) => {
    const files = e.dataTransfer?.files;
    if (!files || files.length === 0) return;
    const imageFiles = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (imageFiles.length > 0) {
      e.preventDefault();
      e.stopPropagation();
      uploadAndInsertImages(imageFiles);
    }
  };

  const exportMarkdownFile = () => {
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title || 'note'}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center bg-white dark:bg-[#07080d] text-slate-400 dark:text-zinc-500 text-xs transition-colors">
        <div className="flex flex-col items-center gap-2">
          <div className="w-6 h-6 border-2 border-purple-600 dark:border-purple-500 border-t-transparent rounded-full animate-spin" />
          <span>正在提取知识星轨...</span>
        </div>
      </div>
    );
  }

  if (!note) {
    return (
      <div className="flex-1 flex items-center justify-center bg-white dark:bg-[#07080d] text-slate-400 dark:text-zinc-500 text-xs transition-colors">
        笔记已不存在
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col h-screen overflow-hidden bg-white dark:bg-[#07080d] transition-colors relative">
      {/* Top Header Toolbar */}
      <header className="h-14 border-b border-slate-200 dark:border-white/10 px-4 sm:px-5 flex items-center justify-between bg-white/95 dark:bg-[#0a0c14]/95 shrink-0 z-10 transition-colors">
        <div className="flex items-center gap-2.5 min-w-0">
          {/* Mobile Menu Button */}
          {onToggleMobileSidebar && (
            <button
              onClick={onToggleMobileSidebar}
              className="p-1.5 rounded-lg text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 md:hidden cursor-pointer"
              title="打开目录"
            >
              <Menu className="w-5 h-5" />
            </button>
          )}

          {/* Note Icon with Selector */}
          <div className="relative">
            <button
              onClick={() => setShowIconPicker(!showIconPicker)}
              className="text-2xl p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 transition-all cursor-pointer select-none flex items-center justify-center"
              title="更换笔记图标"
            >
              {icon}
            </button>
            {showIconPicker && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setShowIconPicker(false)} />
                <div className="absolute left-0 top-full mt-2 w-52 p-2.5 bg-white/95 dark:bg-[#0f121d]/95 border border-slate-200 dark:border-white/10 rounded-2xl shadow-2xl z-50 backdrop-blur-2xl animate-in fade-in zoom-in-95 duration-150">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400 px-1 pb-2 border-b border-slate-100 dark:border-white/5 mb-2 flex items-center justify-between">
                    <span>选择笔记图标</span>
                    <span className="text-[10px] text-slate-400 dark:text-zinc-500 font-mono">ICONS</span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {emojiList.map((em) => (
                      <button
                        key={em}
                        onClick={() => handleIconSelect(em)}
                        className={`w-10 h-10 flex items-center justify-center rounded-xl text-xl transition-all cursor-pointer select-none ${
                          em === icon
                            ? 'bg-purple-100 dark:bg-purple-600/30 border border-purple-400 dark:border-purple-500/50 shadow-inner'
                            : 'hover:bg-slate-100 dark:hover:bg-white/10 hover:scale-105 active:scale-95'
                        }`}
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Sync Status Badge */}
          <div className="flex items-center gap-1.5 text-xs">
            {uploadingImage ? (
              <span className="flex items-center gap-1 text-cyan-600 dark:text-cyan-400 font-mono text-[11px]">
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>上传图片中...</span>
              </span>
            ) : saveStatus === 'synced' ? (
              <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-mono text-[11px]">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400" />
                <span className="hidden sm:inline">已同步</span>
              </span>
            ) : saveStatus === 'saving' ? (
              <span className="flex items-center gap-1 text-purple-600 dark:text-purple-400 font-mono text-[11px]">
                <span className="w-1.5 h-1.5 rounded-full bg-purple-500 dark:bg-purple-400 animate-ping" />
                <span className="hidden sm:inline">保存中...</span>
              </span>
            ) : (
              <span className="flex items-center gap-1 text-amber-600 dark:text-amber-400 font-mono text-[11px]">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500 dark:bg-amber-400" />
                <span className="hidden sm:inline">有未保存变更</span>
              </span>
            )}
          </div>
        </div>

        {/* Right Header Actions */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* View Mode Segmented Controls */}
          <div className="flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/5 text-xs text-slate-600 dark:text-zinc-400">
            <button
              onClick={() => setMode('edit')}
              className={`px-2 py-1 sm:px-2.5 rounded-md transition-colors cursor-pointer ${
                mode === 'edit' ? 'bg-white dark:bg-white/10 text-purple-700 dark:text-white font-medium shadow-xs' : 'hover:text-slate-900 dark:hover:text-zinc-200'
              }`}
              title="仅编辑模式"
            >
              <Edit3 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setMode('split')}
              className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer hidden md:block ${
                mode === 'split' ? 'bg-white dark:bg-white/10 text-purple-700 dark:text-white font-medium shadow-xs' : 'hover:text-slate-900 dark:hover:text-zinc-200'
              }`}
              title="双栏实时对照"
            >
              <Columns className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setMode('preview')}
              className={`px-2 py-1 sm:px-2.5 rounded-md transition-colors cursor-pointer ${
                mode === 'preview' ? 'bg-white dark:bg-white/10 text-purple-700 dark:text-white font-medium shadow-xs' : 'hover:text-slate-900 dark:hover:text-zinc-200'
              }`}
              title="沉浸阅读预览"
            >
              <Eye className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Share Button (Core Requirement) */}
          <button
            onClick={() => onOpenShare(note)}
            className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-all cursor-pointer shadow-xs ${
              note.is_shared === 1
                ? 'bg-gradient-to-r from-cyan-500/15 to-purple-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-400/40 shadow-sm'
                : 'bg-slate-100 dark:bg-white/[0.04] hover:bg-slate-200/70 dark:hover:bg-white/[0.08] text-slate-700 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-white/10'
            }`}
            title="单笔记独立密码分享"
          >
            {note.is_shared === 1 ? (
              note.has_share_password ? (
                <Shield className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
              ) : (
                <Globe className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
              )
            ) : (
              <Share2 className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">{note.is_shared === 1 ? '分享中' : '分享'}</span>
          </button>

          {/* Outline / TOC Toggle */}
          <button
            onClick={() => setShowToc(!showToc)}
            className={`p-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
              showToc ? 'bg-purple-100 dark:bg-purple-600/20 text-purple-700 dark:text-purple-300 border border-purple-300 dark:border-purple-500/30' : 'text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10'
            }`}
            title="大纲目录"
          >
            <ListFilter className="w-4 h-4" />
          </button>

          {/* Export Markdown */}
          <button
            onClick={exportMarkdownFile}
            className="p-1.5 rounded-lg text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 transition-colors cursor-pointer"
            title="导出为 .md 文件"
          >
            <Download className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Quick Markdown Toolbar (Visible in edit or split mode) */}
      {mode !== 'preview' && (
        <div className="h-9 border-b border-slate-200 dark:border-white/5 px-4 sm:px-5 flex items-center gap-1 bg-slate-50/80 dark:bg-[#090b12]/40 text-slate-600 dark:text-zinc-400 text-xs shrink-0 overflow-x-auto select-none transition-colors">
          <button
            onClick={() => insertText('# ', '')}
            className="p-1 rounded hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/10 cursor-pointer"
            title="一级标题 H1"
          >
            <Heading1 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => insertText('## ', '')}
            className="p-1 rounded hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/10 cursor-pointer"
            title="二级标题 H2"
          >
            <Heading2 className="w-3.5 h-3.5" />
          </button>
          <div className="w-px h-3.5 bg-slate-200 dark:bg-white/10 mx-1" />
          <button
            onClick={() => insertText('**', '**')}
            className="p-1 rounded hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/10 cursor-pointer"
            title="加粗"
          >
            <Bold className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => insertText('*', '*')}
            className="p-1 rounded hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/10 cursor-pointer"
            title="斜体"
          >
            <Italic className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => insertText('~~', '~~')}
            className="p-1 rounded hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/10 cursor-pointer"
            title="删除线"
          >
            <Strikethrough className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => insertText('==', '==')}
            className="px-1.5 py-0.5 rounded text-[11px] font-mono hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/10 cursor-pointer"
            title="高亮"
          >
            HL
          </button>
          <div className="w-px h-3.5 bg-slate-200 dark:bg-white/10 mx-1" />
          <button
            onClick={() => insertText('```typescript\n', '\n```')}
            className="p-1 rounded hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/10 cursor-pointer"
            title="代码块"
          >
            <Code className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => insertText('> ', '')}
            className="p-1 rounded hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/10 cursor-pointer"
            title="引用"
          >
            <Quote className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => insertText('> [!NOTE]\n> ', '')}
            className="p-1 rounded hover:text-blue-500 hover:bg-slate-200/60 dark:hover:bg-white/10 cursor-pointer"
            title="Callout 提示框"
          >
            <Info className="w-3.5 h-3.5 text-blue-500 dark:text-blue-400" />
          </button>
          <button
            onClick={() => insertText('$ ', ' $')}
            className="p-1 rounded hover:text-purple-600 dark:hover:text-purple-400 hover:bg-slate-200/60 dark:hover:bg-white/10 cursor-pointer"
            title="KaTeX 数学公式"
          >
            <Sigma className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
          </button>
          <div className="w-px h-3.5 bg-slate-200 dark:bg-white/10 mx-1" />
          <button
            onClick={() => insertText('- [ ] ', '')}
            className="p-1 rounded hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/10 cursor-pointer"
            title="待办任务清单"
          >
            <CheckSquare className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => insertText('- ', '')}
            className="p-1 rounded hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/10 cursor-pointer"
            title="无序列表"
          >
            <List className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => insertText('| 标题 1 | 标题 2 |\n| --- | --- |\n| 内容 1 | 内容 2 |\n', '')}
            className="p-1 rounded hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/10 cursor-pointer"
            title="插入表格"
          >
            <Table className="w-3.5 h-3.5" />
          </button>
          <div className="w-px h-3.5 bg-slate-200 dark:bg-white/10 mx-1" />
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={uploadingImage}
            className="p-1 rounded hover:text-cyan-600 dark:hover:text-cyan-400 hover:bg-slate-200/60 dark:hover:bg-white/10 cursor-pointer disabled:opacity-50"
            title="上传图片（也支持直接 Ctrl+V 粘贴或拖拽图片）"
          >
            <ImagePlus className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                uploadAndInsertImages(Array.from(e.target.files));
                e.target.value = '';
              }
            }}
          />
        </div>
      )}

      {/* Editor Main Canvas Body */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left/Main Editing Area */}
        <div className="flex-1 flex flex-col overflow-hidden">
          {/* Note Title Input */}
          <div className="px-4 sm:px-8 pt-4 sm:pt-6 pb-2 shrink-0">
            <input
              ref={titleInputRef}
              type="text"
              value={title}
              onChange={(e) => handleTitleChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  textareaRef.current?.focus();
                }
              }}
              placeholder="输入笔记标题..."
              className="w-full text-2xl sm:text-3xl font-extrabold tracking-tight bg-transparent text-slate-900 dark:text-white placeholder-slate-300 dark:placeholder-zinc-600 focus:outline-none"
            />
          </div>

          {/* Content Split/Edit/Preview */}
          <div className="flex-1 flex overflow-hidden px-4 sm:px-8 pb-6 gap-6">
            {/* Raw Markdown Editor */}
            {(mode === 'edit' || mode === 'split') && (
              <div className={`h-full flex flex-col ${mode === 'split' ? 'w-1/2' : 'w-full'}`}>
                <textarea
                  ref={textareaRef}
                  value={content}
                  onChange={(e) => handleContentChange(e.target.value)}
                  onKeyDown={handleTextareaKeyDown}
                  onPaste={handleTextareaPaste}
                  onDrop={handleTextareaDrop}
                  placeholder="在此自由书写，支持 Markdown、Tab 缩进、代码高亮、公式、直接 Ctrl+V 粘贴或拖拽上传图片..."
                  className="w-full h-full bg-transparent resize-none focus:outline-none text-sm font-mono leading-relaxed text-slate-800 dark:text-zinc-300 placeholder-slate-400 dark:placeholder-zinc-600 selection:bg-purple-500/30"
                />
              </div>
            )}

            {/* Split Divider */}
            {mode === 'split' && <div className="w-px h-full bg-slate-200 dark:bg-white/5 shrink-0" />}

            {/* Formatted Markdown Preview */}
            {(mode === 'preview' || mode === 'split') && (
              <div className={`h-full overflow-y-auto pr-2 ${mode === 'split' ? 'w-1/2' : 'w-full max-w-4xl mx-auto'}`}>
                <div
                  className="cosmo-prose text-sm leading-relaxed text-slate-800 dark:text-zinc-200 select-text"
                  onClick={handlePreviewClick}
                  dangerouslySetInnerHTML={renderedHtml}
                />
              </div>
            )}
          </div>
        </div>

        {/* Floating Table of Contents */}
        {showToc && (
          <TableOfContents
            content={deferredContent}
            onClose={() => setShowToc(false)}
          />
        )}
      </div>

      {/* Image Lightbox */}
      {lightboxImg && (
        <ImageLightbox
          src={lightboxImg.src}
          alt={lightboxImg.alt}
          onClose={() => setLightboxImg(null)}
        />
      )}
    </div>
  );
};
