"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import { formatBytes, MAX_DOCUMENTS_PER_ORG, MAX_PAGES_PER_PDF, MAX_PDF_BYTES } from "@/lib/limits";
import { apiError, Badge, Banner, Button, Card, ConfirmButton, EmptyState, formatDate, SectionHeader, Spinner } from "./ui";

type Status = "pending" | "processing" | "ready" | "failed";

export type KnowledgeBaseItem = {
  _id: string;
  title: string;
  fileName: string;
  sizeBytes: number;
  pageCount: number;
  chunkCount: number;
  status: Status;
  error?: string;
  createdAt: string;
};

const POLL_MS = 3000;

type Notice = { kind: "error" | "success"; text: string } | null;

function isPdf(file: File) {
  return file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
}

/** Upload, list, poll and delete knowledge-base PDFs. Same API as before: GET/POST /api/knowledge-bases, DELETE /api/knowledge-bases/[id]. */
export function DocumentsPanel({
  canDelete,
  onChanged,
  onCountChange,
}: {
  canDelete: boolean;
  /** Called after anything that changes usage counters (upload, delete, processing finished). */
  onChanged: () => void;
  onCountChange?: (n: number) => void;
}) {
  const router = useRouter();
  const [items, setItems] = useState<KnowledgeBaseItem[] | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/knowledge-bases", { cache: "no-store" });
    if (res.status === 401) return router.push("/login");
    if (!res.ok) return setNotice({ kind: "error", text: await apiError(res) });
    const data = (await res.json()) as { items: KnowledgeBaseItem[] };
    setItems(data.items);
  }, [router]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (items) onCountChange?.(items.length);
  }, [items, onCountChange]);

  // Poll while anything is still being embedded; refresh usage once it settles.
  const busy = items?.some((i) => i.status === "pending" || i.status === "processing") ?? false;
  const wasBusy = useRef(false);
  useEffect(() => {
    if (wasBusy.current && !busy) onChanged();
    wasBusy.current = busy;
    if (!busy) return;
    const t = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(t);
  }, [busy, load, onChanged]);

  const count = items?.length ?? 0;
  const atLimit = count >= MAX_DOCUMENTS_PER_ORG;
  const pct = Math.min(100, Math.round((count / MAX_DOCUMENTS_PER_ORG) * 100));

  /** Early feedback only; the server enforces every limit. */
  function pick(f: File | undefined | null) {
    setNotice(null);
    if (!f) return;
    if (!isPdf(f)) return setNotice({ kind: "error", text: `"${f.name}" isn't a PDF. Only PDF files can be uploaded.` });
    if (f.size > MAX_PDF_BYTES) {
      return setNotice({ kind: "error", text: `"${f.name}" is ${formatBytes(f.size)}. PDFs can be at most ${formatBytes(MAX_PDF_BYTES)}.` });
    }
    if (f.size === 0) return setNotice({ kind: "error", text: `"${f.name}" is empty.` });
    setFile(f);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    if (atLimit || uploading) return;
    const files = e.dataTransfer.files;
    if (files.length > 1) setNotice({ kind: "error", text: "Drop one PDF at a time." });
    else pick(files[0]);
  }

  async function onUpload(e: FormEvent) {
    e.preventDefault();
    if (!file) return setNotice({ kind: "error", text: "Choose a PDF to upload." });
    if (atLimit) return setNotice({ kind: "error", text: `You've reached the limit of ${MAX_DOCUMENTS_PER_ORG} documents. Delete one to upload another.` });
    setNotice(null);
    setUploading(true);
    const form = new FormData();
    form.set("file", file);
    if (title.trim()) form.set("title", title.trim());
    try {
      const res = await fetch("/api/knowledge-bases", { method: "POST", body: form });
      if (!res.ok) return setNotice({ kind: "error", text: await apiError(res) });
      setNotice({ kind: "success", text: `"${file.name}" uploaded. Processing usually takes under a minute.` });
      setFile(null);
      setTitle("");
      if (inputRef.current) inputRef.current.value = "";
      await load();
      onChanged();
    } catch {
      setNotice({ kind: "error", text: "Upload failed: could not reach the server." });
    } finally {
      setUploading(false);
    }
  }

  async function onDelete(item: KnowledgeBaseItem) {
    setNotice(null);
    const res = await fetch(`/api/knowledge-bases/${item._id}`, { method: "DELETE" });
    if (!res.ok) return setNotice({ kind: "error", text: await apiError(res) });
    setNotice({ kind: "success", text: `Deleted "${item.title}".` });
    await load();
    onChanged();
  }

  const disabled = atLimit || uploading;

  return (
    <div className="space-y-6">
      <Card className="p-5 sm:p-6">
        <SectionHeader
          title="Upload a PDF"
          description="Documents are split into page-aware chunks and embedded for retrieval."
          action={
            <div className="w-full min-w-56 sm:w-64">
              <div className="flex items-baseline justify-between text-xs">
                <span className="font-medium tabular-nums">
                  {count} of {MAX_DOCUMENTS_PER_ORG} PDFs
                </span>
                <span className="text-muted">
                  max {MAX_PAGES_PER_PDF} pages · {formatBytes(MAX_PDF_BYTES)}
                </span>
              </div>
              <div
                role="progressbar"
                aria-label="Document quota"
                aria-valuemin={0}
                aria-valuemax={MAX_DOCUMENTS_PER_ORG}
                aria-valuenow={count}
                className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-surface-2"
              >
                <div
                  className={`h-full rounded-full transition-all ${pct >= 100 ? "bg-danger" : pct >= 80 ? "bg-warning" : "bg-accent"}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          }
        />

        <form onSubmit={onUpload} className="mt-5 space-y-4">
          <div
            role="button"
            tabIndex={disabled ? -1 : 0}
            aria-disabled={disabled}
            aria-label="Choose a PDF to upload, or drop one here"
            onClick={() => !disabled && inputRef.current?.click()}
            onKeyDown={(e) => {
              if (!disabled && (e.key === "Enter" || e.key === " ")) {
                e.preventDefault();
                inputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              if (!disabled) setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-9 text-center transition-colors ${
              disabled
                ? "cursor-not-allowed border-border bg-surface-2/40 opacity-70"
                : dragging
                  ? "cursor-copy border-accent bg-accent/8"
                  : "cursor-pointer border-border-strong bg-surface-2/40 hover:border-accent/60 hover:bg-accent/5"
            }`}
          >
            <span className={`flex h-11 w-11 items-center justify-center rounded-full ${dragging ? "bg-accent text-accent-foreground" : "bg-surface text-accent shadow-xs"}`}>
              <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M10 13V3.5M6.5 7L10 3.5 13.5 7M3.5 12.5v2a2 2 0 002 2h9a2 2 0 002-2v-2" />
              </svg>
            </span>
            {atLimit ? (
              <>
                <p className="mt-3 text-sm font-medium">Document limit reached</p>
                <p className="mt-1 text-xs text-muted">Delete a document to upload another.</p>
              </>
            ) : (
              <>
                <p className="mt-3 text-sm font-medium">
                  {dragging ? "Drop to add this PDF" : (
                    <>
                      Drag &amp; drop a PDF, or <span className="text-accent">browse</span>
                    </>
                  )}
                </p>
                <p className="mt-1 text-xs text-muted">
                  PDF only · up to {MAX_PAGES_PER_PDF} pages · {formatBytes(MAX_PDF_BYTES)}
                </p>
              </>
            )}
            <input
              ref={inputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="sr-only"
              tabIndex={-1}
              disabled={disabled}
              onChange={(e) => pick(e.target.files?.[0])}
            />
          </div>

          {file && (
            <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface-2/60 p-3 sm:flex-row sm:items-end">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-danger/10 text-[10px] font-bold text-danger">PDF</span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium" title={file.name}>
                    {file.name}
                  </p>
                  <p className="text-xs text-muted">{formatBytes(file.size)}</p>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="Remove selected file"
                  disabled={uploading}
                  onClick={() => {
                    setFile(null);
                    if (inputRef.current) inputRef.current.value = "";
                  }}
                >
                  Remove
                </Button>
              </div>
              <label className="sm:w-72">
                <span className="text-xs font-medium text-muted">Title (optional)</span>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={200}
                  disabled={uploading}
                  placeholder="Defaults to the file name"
                  className="mt-1 block h-9 w-full rounded-lg border border-border bg-surface px-3 text-sm outline-none focus:border-accent focus:ring-3 focus:ring-ring"
                />
              </label>
              <Button type="submit" variant="primary" loading={uploading} disabled={atLimit}>
                {uploading ? "Uploading…" : "Upload"}
              </Button>
            </div>
          )}
        </form>

        {notice && (
          <Banner kind={notice.kind} onDismiss={() => setNotice(null)} className="mt-4">
            {notice.text}
          </Banner>
        )}
      </Card>

      <Card>
        <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
          <h2 className="text-base font-semibold tracking-tight">Knowledge base</h2>
          {busy && (
            <span className="flex items-center gap-1.5 text-xs text-muted">
              <Spinner className="h-3.5 w-3.5" /> Processing documents…
            </span>
          )}
        </div>

        {items === null ? (
          <div className="space-y-3 p-5">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-10 animate-pulse rounded-md bg-surface-2" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="p-5">
            <EmptyState
              title="No documents yet"
              icon={
                <svg viewBox="0 0 16 16" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
                  <path d="M4.5 2.5h5l3 3v8a1 1 0 01-1 1h-7a1 1 0 01-1-1v-10a1 1 0 011-1zM9.5 2.5v3h3" />
                </svg>
              }
            >
              Upload a PDF above. Answers will cite it by document and page.
            </EmptyState>
          </div>
        ) : (
          <>
            {/* Desktop table */}
            <table className="hidden w-full text-left text-sm sm:table">
              <thead className="bg-surface-2/60 text-xs text-muted">
                <tr>
                  <th className="px-5 py-2.5 font-medium">Document</th>
                  <th className="px-3 py-2.5 text-right font-medium">Pages</th>
                  <th className="px-3 py-2.5 text-right font-medium">Size</th>
                  <th className="px-3 py-2.5 text-right font-medium">Chunks</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium">Uploaded</th>
                  {canDelete && <th className="px-5 py-2.5" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {items.map((item) => (
                  <tr key={item._id} className="align-top transition-colors hover:bg-surface-2/40">
                    <td className="max-w-xs px-5 py-3.5">
                      <div className="truncate font-medium" title={item.title}>
                        {item.title}
                      </div>
                      <div className="truncate text-xs text-muted" title={item.fileName}>
                        {item.fileName}
                      </div>
                    </td>
                    <td className="px-3 py-3.5 text-right tabular-nums">{item.pageCount || "—"}</td>
                    <td className="px-3 py-3.5 text-right whitespace-nowrap tabular-nums">{formatBytes(item.sizeBytes)}</td>
                    <td className="px-3 py-3.5 text-right tabular-nums">{item.status === "ready" ? item.chunkCount : "—"}</td>
                    <td className="px-3 py-3.5">
                      <StatusBadge status={item.status} />
                      {item.status === "failed" && item.error && <p className="mt-1.5 max-w-xs text-xs leading-snug text-danger">{item.error}</p>}
                    </td>
                    <td className="px-3 py-3.5 whitespace-nowrap text-muted">{formatDate(item.createdAt)}</td>
                    {canDelete && (
                      <td className="px-5 py-3 text-right">
                        <ConfirmButton label="Delete" confirmLabel="Delete" prompt="Delete?" onConfirm={() => onDelete(item)} />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Mobile cards */}
            <ul className="divide-y divide-border sm:hidden">
              {items.map((item) => (
                <li key={item._id} className="space-y-2 px-4 py-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{item.title}</p>
                      <p className="truncate text-xs text-muted">{item.fileName}</p>
                    </div>
                    <StatusBadge status={item.status} />
                  </div>
                  <p className="text-xs text-muted tabular-nums">
                    {item.pageCount || "—"} pages · {formatBytes(item.sizeBytes)} · {item.status === "ready" ? `${item.chunkCount} chunks` : "—"} · {formatDate(item.createdAt)}
                  </p>
                  {item.status === "failed" && item.error && <p className="text-xs text-danger">{item.error}</p>}
                  {canDelete && <ConfirmButton label="Delete" confirmLabel="Delete" prompt="Delete?" onConfirm={() => onDelete(item)} />}
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
    </div>
  );
}

function StatusBadge({ status }: { status: Status }) {
  switch (status) {
    case "ready":
      return (
        <Badge tone="success">
          <span className="h-1.5 w-1.5 rounded-full bg-success" /> Ready
        </Badge>
      );
    case "processing":
      return (
        <Badge tone="accent">
          <Spinner className="h-3 w-3" /> Processing
        </Badge>
      );
    case "pending":
      return (
        <Badge tone="neutral">
          <Spinner className="h-3 w-3" /> Queued
        </Badge>
      );
    case "failed":
      return (
        <Badge tone="danger">
          <span className="h-1.5 w-1.5 rounded-full bg-danger" /> Failed
        </Badge>
      );
  }
}
