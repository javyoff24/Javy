"use client";
import { useMemo, useState } from "react";
import { Copy, Play, X, ExternalLink } from "lucide-react";
type Props = { code: string; language: string; label: string; icon: string; children: React.ReactNode };
export default function CodeBlockView({code,language,label,icon,children}:Props) {
  const [preview,setPreview]=useState(false);
  const isHtml=/^(html|htm|xhtml)$/i.test(language);
  const srcDoc=useMemo(()=>code.trim(),[code]);
  return <>
    <div className="javy-code-block">
      <div className="javy-code-header">
        <span className="javy-code-language"><span className="javy-code-language-icon" aria-hidden="true">{icon}</span><span>{label}</span></span>
        <div className="flex items-center gap-1">
          {isHtml&&<button type="button" className="javy-code-copy inline-flex items-center gap-1.5 px-2" title="HTML kodni ishga tushirish" aria-label="HTML kodni ishga tushirish" onClick={()=>setPreview(true)}><Play size={14}/><span className="text-xs font-semibold">Run</span></button>}
          <button type="button" className="javy-code-copy" title="Kodni nusxalash" aria-label="Kodni nusxalash" onClick={()=>navigator.clipboard?.writeText(code)}><Copy size={14}/></button>
        </div>
      </div>
      <pre>{children}</pre>
    </div>
    {preview&&<div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/60 p-3 sm:p-6" role="dialog" aria-modal="true" aria-label="HTML natijasi">
      <section className="flex h-[min(88dvh,760px)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white text-zinc-900 shadow-2xl dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100">
        <header className="flex min-h-14 items-center justify-between gap-3 border-b border-zinc-200 px-4 dark:border-zinc-700">
          <div className="min-w-0"><div className="text-sm font-semibold">HTML Live Preview</div><div className="text-xs text-zinc-500">Kod alohida xavfsiz muhitda ishlaydi</div></div>
          <div className="flex items-center gap-1">
            <button type="button" className="grid h-9 w-9 place-items-center rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800" title="Yangi oynada ochish" onClick={()=>{const blob=new Blob([srcDoc],{type:"text/html"});const url=URL.createObjectURL(blob);const w=window.open(url,"_blank","noopener,noreferrer");if(!w)URL.revokeObjectURL(url);}}><ExternalLink size={17}/></button>
            <button type="button" className="grid h-9 w-9 place-items-center rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800" aria-label="Yopish" onClick={()=>setPreview(false)}><X size={18}/></button>
          </div>
        </header>
        <div className="min-h-0 flex-1 bg-white"><iframe title="HTML natijasi" srcDoc={srcDoc} sandbox="allow-scripts" referrerPolicy="no-referrer" className="h-full w-full border-0" /></div>
        <footer className="flex min-h-11 items-center justify-between border-t border-zinc-200 px-4 text-xs text-zinc-500 dark:border-zinc-700"><span>HTML natijasi</span><button type="button" className="font-semibold text-blue-600 dark:text-blue-400" onClick={()=>setPreview(false)}>Yopish</button></footer>
      </section>
    </div>}
  </>;
}
