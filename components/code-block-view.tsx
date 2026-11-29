"use client";
import { useMemo } from "react";
import { Copy, Play } from "lucide-react";
type Props = { code: string; language: string; label: string; icon: string; children: React.ReactNode };
export default function CodeBlockView({code,language,label,icon,children}:Props) {
  const isHtml=/^(html|htm|xhtml)$/i.test(language);
  const srcDoc=useMemo(()=>code.trim(),[code]);
  function openPreview(){
    const id=typeof crypto!=="undefined"&&"randomUUID" in crypto?crypto.randomUUID():String(Date.now())+"-"+Math.random().toString(36).slice(2);
    const key="javy-html-preview-"+id;
    try { sessionStorage.setItem(key,srcDoc); }
    catch { window.alert("HTML preview uchun xotiradan foydalanishga ruxsat berilmadi."); return; }
    const preview=window.open("/preview/"+encodeURIComponent(id),"_blank");
    if(!preview){sessionStorage.removeItem(key);window.alert("Yangi sahifa ochilmadi. Brauzer sozlamalarida popup oynalarga ruxsat bering.");}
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
