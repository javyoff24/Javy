"use client";

import { useEffect, useRef, useState } from "react";
import { Download, FileText, Image as ImageIcon, LoaderCircle } from "lucide-react";

type Format = "txt" | "md" | "html" | "csv" | "json" | "docx" | "pdf";
type CreateRequest = { id: string; mode: "image" | "file"; prompt: string; format?: Format };
type CreateResult = { mode: "image" | "file"; success: boolean; message?: string };

function downloadText(content: string, format: Exclude<Format, "docx" | "pdf">) {
  const mime: Record<Exclude<Format, "docx" | "pdf">, string> = {
    txt: "text/plain;charset=utf-8", md: "text/markdown;charset=utf-8", html: "text/html;charset=utf-8",
    csv: "text/csv;charset=utf-8", json: "application/json;charset=utf-8",
  };
  const blob = new Blob(["\uFEFF", content], { type: mime[format] });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url; anchor.download = "javy-yaratgan-fayl." + format;
  document.body.appendChild(anchor); anchor.click(); anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function CreateTools({ request, onComplete }: { request: CreateRequest | null; onComplete?: (result: CreateResult) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [image, setImage] = useState("");
  const [fileContent, setFileContent] = useState("");
  const [format, setFormat] = useState<Format>("md");
  const processedRequest = useRef("");
  const imageUrlRef = useRef("");

  useEffect(() => () => { if (imageUrlRef.current) URL.revokeObjectURL(imageUrlRef.current); }, []);

  useEffect(() => {
    if (!request || processedRequest.current === request.id) return;
    processedRequest.current = request.id;
    setBusy(true); setError(""); setImage(""); setFileContent("");
    const activeFormat = request.format || "md";
    setFormat(activeFormat);
    (async () => {
      try {
        const guestName = localStorage.getItem("javy-guest-name") || "";
        const endpoint = request.mode === "image" ? "/api/images/generate" : "/api/files/generate";
        const response = await fetch(endpoint, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: request.prompt.trim(), format: activeFormat, guestName }),
        });
        if (!response.ok) {
          const result = await response.json().catch(() => ({}));
          throw new Error(result.error || "Yaratishda xatolik yuz berdi.");
        }
        if (request.mode === "image") {
          const type = response.headers.get("content-type") || "";
          if (!type.startsWith("image/")) throw new Error("Server rasm faylini qaytarmadi. Qayta urinib ko‘ring.");
          const blob = await response.blob();
          if (!blob.size) throw new Error("Yaratilgan rasm bo‘sh qaytdi. Qayta urinib ko‘ring.");
          const imageUrl = URL.createObjectURL(blob);
          if (imageUrlRef.current) URL.revokeObjectURL(imageUrlRef.current);
          imageUrlRef.current = imageUrl;
          setImage(imageUrl);
        } else {
          const result = await response.json();
          setFileContent(result.content);
        }
        onComplete?.({ mode: request.mode, success: true });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Ulanishda xatolik. Qayta urinib ko‘ring.";
        setError(message);
        onComplete?.({ mode: request.mode, success: false, message });
      } finally { setBusy(false); }
    })();
  }, [request, onComplete]);

  async function exportFile() {
    if (format === "pdf") {
      const id = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now());
      try { sessionStorage.setItem("javy-pdf-" + id, fileContent); }
      catch { setError("PDF tayyorlash uchun brauzer xotirasiga ruxsat kerak."); return; }
      const tab = window.open("/export/pdf/" + encodeURIComponent(id), "_blank");
      if (!tab) setError("PDF saqlash oynasi bloklandi. Brauzer popup ruxsatini tekshiring.");
      return;
    }
    if (format === "docx") {
      try {
        const { Document, Packer, Paragraph, TextRun } = await import("docx");
        const doc = new Document({ sections: [{ children: fileContent.split(/\r?\n/).map(line => new Paragraph({ children: [new TextRun(line)] })) }] });
        const blob = await Packer.toBlob(doc);
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a"); a.href = url; a.download = "javy-yaratgan-fayl.docx";
        document.body.appendChild(a); a.click(); a.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch { setError("Word faylini tayyorlab bo‘lmadi. Qayta urinib ko‘ring."); }
      return;
    }
    downloadText(fileContent, format);
  }

  return <div className="my-3 w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-800 shadow-sm dark:border-white/10 dark:bg-[#202127] dark:text-slate-100" aria-live="polite">
    {busy ? <div className="flex items-center gap-3 px-4 py-4">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/10"><LoaderCircle size={21} className="animate-spin"/></span>
      <span><strong className="block text-sm font-semibold">{request?.mode === "image" ? "Rasm yaratilmoqda" : "Fayl yaratilmoqda"}</strong><span className="text-xs text-slate-500 dark:text-slate-400">Javy tayyorlayapti, biroz kuting...</span></span>
      <span className="ml-auto flex gap-1"><i className="h-1.5 w-1.5 animate-bounce rounded-full bg-blue-500"/><i className="h-1.5 w-1.5 animate-bounce rounded-full bg-blue-500 [animation-delay:120ms]"/><i className="h-1.5 w-1.5 animate-bounce rounded-full bg-blue-500 [animation-delay:240ms]"/></span>
    </div> : error ? <div className="px-4 py-3 text-sm text-rose-600 dark:text-rose-300">{error}</div> : image ? <div className="p-3">
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold"><ImageIcon size={17}/> Rasm tayyor</div>
      <img src={image} alt="Javy yaratgan rasm" className="max-h-[520px] w-full rounded-xl border border-slate-200 object-contain dark:border-white/10"/>
      <a href={image} download="javy-image.png" className="mt-3 flex items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium hover:bg-slate-50 dark:border-white/10 dark:hover:bg-white/5"><Download size={16}/> Rasmni saqlash</a>
    </div> : fileContent ? <div className="flex items-center gap-3 p-3">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/10"><FileText size={21}/></span>
      <span className="min-w-0 flex-1"><strong className="block text-sm">Fayl tayyor</strong><span className="text-xs text-slate-500 dark:text-slate-400">javy-yaratgan-fayl.{format}</span></span>
      <button type="button" onClick={exportFile} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-blue-600 px-3 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"><Download size={16}/> Yuklab olish</button>
    </div> : null}
  </div>;
}
