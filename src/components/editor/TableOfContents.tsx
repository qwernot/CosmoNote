import React, { useMemo } from 'react';
import { extractHeadings } from '../../lib/markdown';
import { ListFilter, X } from 'lucide-react';

interface TableOfContentsProps {
  content: string;
  onClose: () => void;
}

export const TableOfContents: React.FC<TableOfContentsProps> = React.memo(({ content, onClose }) => {
  const headings = useMemo(() => extractHeadings(content), [content]);

  const scrollToHeading = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="w-64 border-l border-slate-200 dark:border-white/10 bg-white/95 dark:bg-[#0a0c14]/95 p-4 shrink-0 flex flex-col justify-between transition-colors animate-in slide-in-from-right duration-200">
      <div>
        <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-white/5 mb-3">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-purple-600 dark:text-purple-400">
            <ListFilter className="w-3.5 h-3.5" />
            <span>文档大纲 (TOC)</span>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded text-slate-400 dark:text-zinc-500 hover:text-slate-700 dark:hover:text-zinc-300 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {headings.length === 0 ? (
          <p className="text-xs text-slate-400 dark:text-zinc-500 py-6 text-center italic">
            尚未检测到标题，使用 # 标示章节
          </p>
        ) : (
          <div className="space-y-1.5 max-h-[70vh] overflow-y-auto pr-1">
            {headings.map((h, i) => (
              <button
                key={i}
                onClick={() => scrollToHeading(h.id)}
                className="w-full text-left text-xs text-slate-600 dark:text-zinc-400 hover:text-purple-600 dark:hover:text-purple-300 truncate py-1 transition-colors block cursor-pointer"
                style={{ paddingLeft: `${(h.level - 1) * 12}px` }}
              >
                {h.text}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="pt-3 border-t border-slate-200 dark:border-white/5 text-[11px] text-slate-400 dark:text-zinc-500 text-center font-mono">
        Cosmo Starlight Navigator
      </div>
    </div>
  );
});
