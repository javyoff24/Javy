"use client";
import { useMemo } from "react";
import { Copy, Play } from "lucide-react";
type Props = { code: string; language: string; label: string; icon: string; children: React.ReactNode };
export default function CodeBlockView({code,language,label,icon,children}:Props) {
  const isHtml=/^(html|htm|xhtml)$/i.test(language);
  const srcDoc=useMemo(()=>code.trim(),[code]);
  function openPreview(){
    const preview=window.open("","_blank");
    if(!preview){window.alert("Yangi oyna ochilmadi. Brauzerda popup oynalarga ruxsat bering.");return;}
    preview.document.title="Javy — HTML preview";
    preview.document.documentElement.style.height="100%";
    preview.document.body.style.cssText="margin:0;height:100%;background:#fff;";
    const frame=preview.document.createElement("iframe");
    frame.title="HTML preview";
    frame.setAttribute("sandbox","allow-scripts");
    frame.style.cssText="display:block;width:100%;height:100%;border:0;background:white;";
    frame.srcdoc=srcDoc;
    preview.document.body.appendChild(frame);
  }
  return <div className="javy-code-block">
    <div className="javy-code-header">
      <span className="javy-code-language"><span className="javy-code-language-icon" aria-hidden="true">{icon}</span><span>{label}</span></span>
      <div className="flex items-center gap-1">
        {isHtml&&<button type="button" className="javy-code-copy" title="HTML ni ishga tushirish" aria-label="HTML ni ishga tushirish" onClick={openPreview}><Play size={14}/></button>}
        <button type="button" className="javy-code-copy" title="Kodni nusxalash" aria-label="Kodni nusxalash" onClick={()=>navigator.clipboard?.writeText(code)}><Copy size={14}/></button>
      </div>
    </div>
    <pre>{children}</pre>
  </div>;
}
