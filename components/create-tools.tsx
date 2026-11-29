"use client";

import { useEffect, useRef, useState } from "react";
import { Download, FilePlus2, ImagePlus, LoaderCircle, X } from "lucide-react";

type Format = "txt" | "md" | "html" | "csv" | "json" | "docx" | "pdf";

function downloadText(content: string, format: Exclude<Format, "docx" | "pdf">) {
  const mime: Record<Exclude<Format, "docx" | "pdf">, string> = {
    txt: "text/plain;charset=utf-8",
    md: "text/markdown;charset=utf-8",
    html: "text/html;charset=utf-8",
    csv: "text/csv;charset=utf-8",
    json: "application/json;charset=utf-8",
  };
  const blob = new Blob(["\uFEFF", content], { type: mime[format] });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "javy-yaratgan-fayl." + format;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

type CreateRequest = { id: string; mode: "image" | "file"; prompt: string; format?: Format };
type CreateResult = { mode: "image" | "file"; success: boolean; message?: string };
export default function CreateTools({ request, onComplete }: { request: CreateRequest | null; onComplete?: (result: CreateResult) => void }) {
  const [mode, setMode] = useState<"image" | "file" | null>(null);
  const [prompt, setPrompt] = useState("");
  const [format, setFormat] = useState<Format>("md");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [image, setImage] = useState("");
  const [fileContent, setFileContent] = useState("");
  const processedRequest = useRef("");
  useEffect(() => {
    if (!request || processedRequest.current === request.id) return;
    processedRequest.current = request.id;
    setMode(request.mode);
    setPrompt(request.prompt);
    setFormat(request.format || "md");
    setError(""); setImage(""); setFileContent("");
    void generate(request);
  }, [request]);

  function close() {
    if (busy) return;
    setMode(null); setPrompt(""); setError(""); setImage(""); setFileContent("");
  }

  async function exportFile() {
    if (format === "pdf") {
      const id = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now());
      try { sessionStorage.setItem("javy-pdf-" + id, fileContent); }
      catch { setError("PDF tayyorlash uchun brauzer xotirasiga ruxsat kerak."); return; }
      const tab = window.open("/export/pdf/" + encodeURIComponent(id), "_blank");
      if (!tab) setError("Yangi oyna ochilmadi. Brauzer popup sozlamalarini tekshiring.");
      return;
    }
    if (format === "docx") {
      try {
        const { Document, Packer, Paragraph, TextRun } = await import("docx");
        const paragraphs = fileContent.split(/\r?\n/).map(line => new Paragraph({ children: [new TextRun(line)] }));
        const doc = new Document({ sections: [{ children: paragraphs }] });
        const blob = await Packer.toBlob(doc);
        const url = URL.createObjectURL(blob);
        const anchor = window.document.createElement("a");
        anchor.href = url; anchor.download = "javy-yaratgan-fayl.docx";
        window.document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
      } catch {
        setError("DOCX faylni tayyorlab bo‘lmadi. Qayta urinib ko‘ring.");
      }
      return;
    }
    downloadText(fileContent, format);
  }

  async function generate(autoRequest?: CreateRequest) {
    const activeMode = autoRequest?.mode || mode;
    const activePrompt = autoRequest?.prompt || prompt;
    const activeFormat = autoRequest?.format || format;
    if (activePrompt.trim().length < 4) { setError("Iltimos, vazifani batafsilroq yozing."); onComplete?.({ mode: activeMode || "file", success: false, message: "Vazifa juda qisqa." }); return; }
    setBusy(true); setError(""); setImage(""); setFileContent("");
    try {
      const guestName = typeof window !== "undefined" ? localStorage.getItem("javy-guest-name") || "" : "";
      const endpoint = activeMode === "image" ? "/api/images/generate" : "/api/files/generate";
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: activePrompt.trim(), format: activeFormat, guestName }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Yaratishda xatolik yuz berdi.");
      if (activeMode === "image") setImage(result.image);
      else setFileContent(result.content);
      onComplete?.({ mode: activeMode || "file", success: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Ulanishda xatolik. Qayta urinib ko‘ring.";
      setError(message);
      onComplete?.({ mode: activeMode || "file", success: false, message });
    } finally {
      setBusy(false);
    }
  }

  return <>
    {mode && <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-3" onMouseDown={e => { if (e.target === e.currentTarget) close(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="javy-create-title" className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-white/10 dark:bg-[#202127]">
        <header className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-white/10">
          <div className="flex items-center gap-2 text-sm font-semibold">{mode === "image" ? <ImagePlus size={18}/> : <FilePlus2 size={18}/>}<h2 id="javy-create-title">{mode === "image" ? "AI rasm yaratish" : "AI fayl yaratish"}</h2></div>
          <button type="button" onClick={close} disabled={busy} aria-label="Yopish" className="rounded-lg p-2 hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-white/10"><X size={18}/></button>
        </header>
        <div className="space-y-3 p-4">
          <label className="block text-sm font-medium">{mode === "image" ? "Qanday rasm yaratamiz?" : "Qanday fayl kerak?"}</label>
          <textarea value={prompt} onChange={e => setPrompt(e.target.value)} rows={4} maxLength={mode === "image" ? 1200 : 3000} placeholder={mode === "image" ? "Masalan: tog‘lar orasida joylashgan sokin ko‘l, tonggi yorug‘lik, realistik uslub..." : "Masalan: HTML va CSS bilan shaxsiy portfolio sahifasi yarat..."} className="w-full resize-y rounded-xl border border-slate-200 bg-white p-3 text-sm outline-none focus:border-blue-500 dark:border-white/10 dark:bg-[#292c34]"/>
          {mode === "file" && <div className="flex items-center gap-3"><label htmlFor="javy-file-format" className="text-sm text-slate-600 dark:text-slate-300">Format</label><select id="javy-file-format" value={format} onChange={e => setFormat(e.target.value as Format)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-white/10 dark:bg-[#292c34]"><option value="md">Markdown (.md)</option><option value="txt">Matn (.txt)</option><option value="html">HTML (.html)</option><option value="csv">CSV (.csv)</option><option value="json">JSON (.json)</option><option value="docx">Word (.docx)</option><option value="pdf">PDF (.pdf)</option></select></div>}
          {error && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-200">{error}</p>}
          {image && mode === "image" && <div className="space-y-2"><img src={image} alt="Javy yaratgan rasm" className="max-h-[55dvh] w-full rounded-xl border border-slate-200 object-contain dark:border-white/10"/><a href={image} download="javy-image.png" className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium hover:bg-slate-50 dark:border-white/10 dark:hover:bg-white/5"><Download size={16}/> Rasmni saqlash</a></div>}
          {fileContent && mode === "file" && <div className="space-y-2"><p className="text-xs text-slate-500">Fayl tayyor. PDF uchun chop etish oynasida “PDF sifatida saqlash”ni tanlang.</p><textarea readOnly value={fileContent} rows={8} className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs dark:border-white/10 dark:bg-black/20"/><button type="button" onClick={exportFile} className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-700 dark:bg-white dark:text-slate-900"><Download size={16}/> Faylni yuklab olish</button></div>}
          {!image && !fileContent && <button type="button" onClick={generate} disabled={busy || prompt.trim().length < 4} className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white dark:text-slate-900">{busy ? <><LoaderCircle size={16} className="animate-spin"/>{mode === "image" ? "Rasm yaratilmoqda..." : "Fayl tayyorlanmoqda..."}</> : mode === "image" ? <><ImagePlus size={16}/> Rasm yaratish</> : <><FilePlus2 size={16}/> Fayl yaratish</>}</button>}
          {image && <button type="button" onClick={() => {setImage("");setPrompt("");}} className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium hover:bg-slate-50 dark:border-white/10 dark:hover:bg-white/5">Yana rasm yaratish</button>}
          {fileContent && <button type="button" onClick={() => {setFileContent("");setPrompt("");}} className="w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium hover:bg-slate-50 dark:border-white/10 dark:hover:bg-white/5">Yangi fayl yaratish</button>}
        </div>
      </section>
    </div>}
  </>;
}
