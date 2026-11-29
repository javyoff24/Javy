"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Printer } from "lucide-react";

export default function PdfExportPage() {
  const params = useParams<{ id: string }>();
  const [content, setContent] = useState<string | null>(null);

  useEffect(() => {
    try {
      const key = "javy-pdf-" + params.id;
      setContent(sessionStorage.getItem(key));
      sessionStorage.removeItem(key);
    } catch {
      setContent("");
    }
  }, [params.id]);

  if (content === null) return <main className="grid min-h-screen place-items-center text-sm text-slate-500">Hujjat tayyorlanmoqda…</main>;
  if (!content) return <main className="grid min-h-screen place-items-center p-6 text-center text-sm text-slate-600">PDF hujjat ma’lumoti topilmadi. Javy’dan qayta urinib ko‘ring.</main>;

  return <main className="min-h-screen bg-slate-100 p-4 text-slate-900 print:bg-white print:p-0">
    <div className="mx-auto mb-4 flex max-w-4xl items-center justify-between print:hidden">
      <span className="text-sm font-semibold">Javy — PDF hujjat</span>
      <button onClick={() => window.print()} className="flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white"><Printer size={16}/> PDF sifatida saqlash</button>
    </div>
    <article className="mx-auto min-h-[90vh] max-w-4xl whitespace-pre-wrap break-words bg-white p-8 text-[14px] leading-7 shadow-sm print:min-h-0 print:max-w-none print:p-0 print:text-black print:shadow-none">{content}</article>
    <style jsx global>{`@page { size: A4; margin: 18mm; } @media print { body { background: white !important; } }`}</style>
  </main>;
}
