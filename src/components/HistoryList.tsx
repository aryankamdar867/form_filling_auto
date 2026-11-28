"use client";

import type { HistoryEntry } from "@/lib/types";

interface Props {
  history: HistoryEntry[];
  onOpen: (url: string) => void;
  onClear: () => void;
}

const fmt = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
};

export function HistoryList({ history, onOpen, onClear }: Props) {
  if (history.length === 0) {
    return <p className="text-sm text-slate-500 dark:text-slate-400">Forms you submit will appear here.</p>;
  }
  return (
    <div>
      <ul className="divide-y divide-slate-200 dark:divide-slate-800">
        {history.map((h) => (
          <li key={h.id} className="flex items-center justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{h.title}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {fmt(h.submittedAt)} · {h.method === "direct" ? "Submitted directly" : "Opened pre-filled"}
              </p>
            </div>
            <button className="btn btn-ghost shrink-0 px-2 py-1 text-xs" onClick={() => onOpen(h.url)}>
              Fill again
            </button>
          </li>
        ))}
      </ul>
      <button className="mt-2 text-xs text-slate-500 underline hover:text-rose-600" onClick={onClear}>
        Clear history
      </button>
    </div>
  );
}
