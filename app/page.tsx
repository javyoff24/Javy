"use client";

import { useEffect, useRef, useState } from "react";
import React from "react";
import { useSession, signOut } from "next-auth/react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { Copy, Code2, Menu, Moon, Plus, ArrowUp, Mic, Pause, Settings2, Sun, Square, Trash2, Pencil, X, RefreshCw, Globe, LoaderCircle, Paperclip, FileText, Eye, LogOut, UserRound, Volume2, VolumeX, ThumbsUp, ThumbsDown, Image as ImageIcon, Brain, Gauge, Zap } from "lucide-react";
import JavyLogo from "@/components/javy-logo";
import CodeBlockView from "@/components/code-block-view";
import CreateTools from "@/components/create-tools";

type Attachment = { name: string; type: string; size: number; data?: string };
type Message = { role: "user" | "assistant"; content: string; artifact?: CreateRequest; attachments?: Attachment[]; sources?: { title: string; url: string; domain: string }[]; images?: { title: string; imageUrl: string; sourceUrl: string; domain: string }[]; searchStatus?: "success" | "failed"; feedback?: "up" | "down" };
type Chat = { id: string; title: string; messages: Message[]; updatedAt: number };
type CreateRequest = { id: string; mode: "image" | "file"; prompt: string; format?: "txt" | "md" | "html" | "csv" | "json" | "docx" | "pdf" };
type Usage = { admin: boolean; hourlyLimit: number | null; hourlyUsed: number; hourlyRemaining: number | null; chatLimit: number; chatUsed: number; chatRemaining: number | null };
const DEFAULT_PROMPT = "Sen Javy'san, foydalanuvchi qaysi tilda yozsa, shu tilda (ayniqsa o'zbek tilida) aniq va do'stona javob ber";
const MODEL_OPTIONS = [{id:"javy",label:"Javy",detail:"Asosiy model"},{id:"javy-beta",label:"Javy Beta",detail:"Tezkor va yengil"},{id:"javy-code",label:"Javy Code",detail:"Dasturlash uchun"}];
const MODELS = MODEL_OPTIONS.map(item=>item.id);
function codeLanguageMeta(raw:string){
  const key=(raw||"text").toLowerCase().replace(/^language-/,"").trim();
  const known:Record<string,{label:string;icon:string}>={
    python:{label:"Python",icon:"🐍"},py:{label:"Python",icon:"🐍"},
    javascript:{label:"JavaScript",icon:"🟨"},js:{label:"JavaScript",icon:"🟨"},
    typescript:{label:"TypeScript",icon:"🔷"},ts:{label:"TypeScript",icon:"🔷"},
    tsx:{label:"TSX",icon:"⚛️"},jsx:{label:"JSX",icon:"⚛️"},
    html:{label:"HTML",icon:"🌐"},css:{label:"CSS",icon:"🎨"},scss:{label:"SCSS",icon:"🎨"},
    java:{label:"Java",icon:"☕"},cpp:{label:"C++",icon:"⚙️"},c:{label:"C",icon:"⚙️"},
    csharp:{label:"C#",icon:"🟪"},cs:{label:"C#",icon:"🟪"},go:{label:"Go",icon:"🐹"},
    rust:{label:"Rust",icon:"🦀"},php:{label:"PHP",icon:"🐘"},ruby:{label:"Ruby",icon:"💎"},
    sql:{label:"SQL",icon:"🗄️"},json:{label:"JSON",icon:"📋"},yaml:{label:"YAML",icon:"📋"},
    yml:{label:"YAML",icon:"📋"},bash:{label:"Bash",icon:"⌨️"},sh:{label:"Shell",icon:"⌨️"},
    shell:{label:"Shell",icon:"⌨️"},powershell:{label:"PowerShell",icon:"💠"},
    markdown:{label:"Markdown",icon:"📝"},md:{label:"Markdown",icon:"📝"},
    xml:{label:"XML",icon:"🧩"},dockerfile:{label:"Dockerfile",icon:"🐳"},text:{label:"Text",icon:"📄"}
  };
  return known[key]||{label:key?key.toUpperCase():"Code",icon:"</>"};
}
const uid = () => Math.random().toString(36).slice(2, 10);
const isImageFile = (file: { name: string; type: string }) => file.type.startsWith("image/") || /\.(png|jpe?g|webp)$/i.test(file.name);
const suggestions = ["Next.js nima va u qanday ishlaydi?","Menga haftalik o'qish rejasini tuzib ber","Python'da oddiy kalkulyator yoz","Sun'iy intellektni sodda tushuntir"];

function cleanAssistantText(value: string) {
  // Explicit math fences are rendered as KaTeX; ordinary code fences stay literal.
  const mathFences = value.replace(/(^|\n)(\`\`\`|~~~)\s*(math|latex|tex)\s*\n([\s\S]*?)\n\2\s*(?=\n|$)/gi, (_, lineStart, _fence, _language, math) =>
    lineStart + "$" + "$\n" + math.trim() + "\n" + "$" + "$"
  );

  const codeBlocks: string[] = [];
  // Protect fenced code blocks first, so their contents remain untouched.
  const protectedCode = mathFences.replace(/(\`\`\`[\s\S]*?\`\`\`|~~~[\s\S]*?~~~)/g, (code) => {
    codeBlocks.push(code);
    return "@@JAVY_CODE_" + (codeBlocks.length - 1) + "@@";
  });

  // Render LaTeX expressions wrapped in single backticks as math.
  // Ordinary inline code (for example, \`const x = 1\`) remains code.
  const inlineMath = protectedCode.replace(/\`([^\`\n]+)\`/g, (code, math) => {
    const expression = math.trim();
    const looksLikeMath = /\\(?:frac|dfrac|tfrac|sqrt|sum|int|lim|prod|pm|times|cdot|alpha|beta|pi|theta|begin)|^[a-zA-Z](?:_[a-zA-Z0-9]+)?\s*(?:=|<|>)\s*[^;{}]+$|[a-zA-Z]\s*\^\s*\{?/.test(expression);
    return looksLikeMath ? "$" + expression + "$" : code;
  });

  // Normalize standard LaTeX delimiters, including formulas embedded in lists and quotes.
  const normalizedDelimiters = inlineMath
    .replace(/(^|\n)([^\n]*)\\\[([\s\S]*?)\\\]/g, (_, lineStart, before, math) => {
      const embedded = before.trim().length > 0;
      return lineStart + before + (embedded ? "$" + math.trim() + "$" : "$" + "$\n" + math.trim() + "\n" + "$" + "$");
    })
    .replace(/\\\(([\s\S]*?)\\\)/g, (_, math) => "$" + math.trim() + "$");

  // Also accept the legacy [ ... ] formula notation used by earlier Javy responses.
  const normalized = normalizedDelimiters.replace(/(^|\n)([^\n]*)\[\s*([^\]\n]*?(?:\\(?:frac|sqrt|sum|int|lim|pm|begin)|[=^_])[^\]\n]*?)\s*\]/g, (_, lineStart, before, math) => {
    const isEmbedded = before.trim().length > 0;
    return lineStart + before + (isEmbedded ? "$" + math.trim() + "$" : "$" + "$\n" + math.trim() + "\n" + "$" + "$");
  });

  const restoredCode = normalized.replace(/@@JAVY_CODE_(\d+)@@/g, (_, index) => codeBlocks[Number(index)]);
  return restoredCode
    .replace(/【\s*\d+†L\d+(?:-L?\d+)?】/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}




function getCodeText(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(getCodeText).join("");
  if (React.isValidElement(node)) return getCodeText((node.props as { children?: React.ReactNode }).children);
  return "";
}

const MessageMarkdown = React.memo(function MessageMarkdown({ content }: { content: string }) {
  return <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex, rehypeHighlight]} components={{pre:({children})=>{const child=React.Children.toArray(children).find(React.isValidElement) as React.ReactElement<any>|undefined;const cls=child?.props?.className||"";const lang=(cls.match(/language-([\w+-]+)/)||[])[1]||"text";const meta=codeLanguageMeta(lang);const code=getCodeText(child?.props?.children);return <CodeBlockView code={code} language={lang} label={meta.label} icon={meta.icon}>{children}</CodeBlockView>},table:({children})=><div className="markdown-table-wrap"><table>{children}</table></div>,img:({src,alt})=><span className="web-image-card"><img src={src} alt={alt||"Internetdan topilgan rasm"} loading="lazy"/><span className="web-image-caption">{alt}</span></span>,a:({href,children})=>{let site="Sayt";let favicon="";try{const url=new URL(href||"");if(!["http:","https:"].includes(url.protocol))throw new Error("Invalid URL");site=url.hostname.replace(/^www\./i,"");favicon="https://www.google.com/s2/favicons?domain="+url.hostname+"&sz=64";}catch{return <span>{children}</span>;}return <a href={href} target="_blank" rel="noopener noreferrer" title={site} className="my-1 inline-flex max-w-full items-center gap-2 rounded-lg border border-blue-200/70 bg-blue-50 px-2.5 py-1.5 text-sm font-semibold !text-blue-700 !no-underline transition hover:border-blue-300 hover:bg-blue-100 dark:border-blue-400/20 dark:bg-blue-500/10 dark:!text-blue-300 dark:hover:bg-blue-500/20"><span className="relative grid h-5 w-5 shrink-0 place-items-center overflow-hidden rounded-md bg-white"><Globe size={14} className="absolute text-slate-400"/><img src={favicon} alt="" className="absolute h-5 w-5 bg-white object-contain" onError={e=>{e.currentTarget.style.display="none";}}/></span><span className="truncate">{site}</span><span className="text-[10px] opacity-60">↗</span></a>}}} >{cleanAssistantText(content)}</ReactMarkdown>;
});

function PdfCanvasViewer({ url }: { url: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState("PDF ochilmoqda...");
  const [scale, setScale] = useState(1.15);

  useEffect(() => {
    let cancelled = false;
    let loadingTask: any;
    let pdfDocument: any;

    async function renderPdf() {
      const container = containerRef.current;
      if (!container) return;
      container.replaceChildren();
      setStatus("PDF sahifalari yuklanmoqda...");
      try {
        const pdfjs: any = await import("pdfjs-dist/legacy/build/pdf.mjs");
        pdfjs.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjs.version}/pdf.worker.min.mjs`;
        loadingTask = pdfjs.getDocument({ url });
        pdfDocument = await loadingTask.promise;
        if (cancelled) return;
        setStatus("");
        for (let pageNumber = 1; pageNumber <= pdfDocument.numPages; pageNumber += 1) {
          if (cancelled || !containerRef.current) break;
          const pdfPage = await pdfDocument.getPage(pageNumber);
          const viewport = pdfPage.getViewport({ scale });
          const wrapper = document.createElement("section");
          wrapper.className = "pdf-page";
          const label = document.createElement("div");
          label.className = "pdf-page-label";
          label.textContent = `Sahifa ${pageNumber} / ${pdfDocument.numPages}`;
          const canvas = document.createElement("canvas");
          canvas.className = "pdf-page-canvas";
          const context = canvas.getContext("2d");
          if (!context) continue;
          const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
          canvas.width = Math.floor(viewport.width * pixelRatio);
          canvas.height = Math.floor(viewport.height * pixelRatio);
          canvas.style.width = `${viewport.width}px`;
          canvas.style.height = `${viewport.height}px`;
          wrapper.append(label, canvas);
          containerRef.current.appendChild(wrapper);
          await pdfPage.render({
            canvasContext: context,
            viewport,
            transform: pixelRatio === 1 ? undefined : [pixelRatio, 0, 0, pixelRatio, 0, 0],
          }).promise;
        }
      } catch (error: any) {
        if (!cancelled) setStatus(error?.message || "PDF faylni ko‘rsatib bo‘lmadi.");
      }
    }
    renderPdf();
    return () => {
      cancelled = true;
      try { pdfDocument?.destroy?.(); } catch {}
      try { loadingTask?.destroy?.(); } catch {}
    };
  }, [url, scale]);

  return <div className="pdf-viewer">
    <div className="pdf-toolbar">
      <span className="text-xs text-slate-500 dark:text-slate-400">PDF hujjat</span>
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => setScale(value => Math.max(.65, +(value - .15).toFixed(2)))} className="pdf-zoom-button" aria-label="Kichraytirish">−</button>
        <span className="min-w-12 text-center text-xs tabular-nums">{Math.round(scale * 100)}%</span>
        <button type="button" onClick={() => setScale(value => Math.min(2.2, +(value + .15).toFixed(2)))} className="pdf-zoom-button" aria-label="Kattalashtirish">+</button>
      </div>
    </div>
    {status && <p className="px-4 py-6 text-center text-sm text-slate-500 dark:text-slate-400">{status}</p>}
    <div ref={containerRef} className="pdf-pages" />
  </div>;
}

export default function Home() {
  const { data: session } = useSession();
  const [chats,setChats] = useState<Chat[]>([]);
  const [activeId,setActiveId] = useState("");
  const [input,setInput] = useState("");
  const [voiceListening,setVoiceListening] = useState(false);
  const recognitionRef = useRef<any>(null);
  const [files,setFiles] = useState<File[]>([]);
  const [attachMenuOpen,setAttachMenuOpen] = useState(false);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const speechRunRef = useRef(0);
  const [viewer,setViewer] = useState<{url:string;name:string;type:string;content?:string}|null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [theme,setTheme] = useState("system");
  const [dark,setDark] = useState(false);
  const [sidebar,setSidebar] = useState(false);
  const [settings,setSettings] = useState(false);
  const [guestId,setGuestId] = useState("");
  const [usage,setUsage] = useState<Usage|null>(null);
  const [usageStorage,setUsageStorage] = useState("local");
  const [usageError,setUsageError] = useState("");
  const [messageMenu,setMessageMenu] = useState<{index:number;x:number;y:number}|null>(null);
  const [chatMenu,setChatMenu] = useState<{id:string;x:number;y:number}|null>(null);
  const [selectedMessages,setSelectedMessages] = useState<number[]>([]);
  const pressTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const suppressChatClick=useRef(false);
  const [model,setModel] = useState("javy");
  const [prompt,setPrompt] = useState(DEFAULT_PROMPT);
  const [memory,setMemory] = useState("");
  const [busy,setBusy] = useState(false);
  const [showIntro,setShowIntro] = useState(true);
  const [introStyle,setIntroStyle] = useState(0);
  const [createRequest,setCreateRequest] = useState<CreateRequest|null>(null);
  const [searching,setSearching] = useState(false);
  const [analyzingImage,setAnalyzingImage] = useState(false);
  const [speakingIndex,setSpeakingIndex] = useState<number|null>(null);
  const [error,setError] = useState("");
  const [providerLimit,setProviderLimit] = useState(false);
  const abortRef = useRef<AbortController|null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const active = chats.find(c=>c.id===activeId);
  const messages = active?.messages ?? [];

  useEffect(()=>{
    try { const previous = Number(sessionStorage.getItem("javy-intro-style") || "0") % 3; setIntroStyle(previous); sessionStorage.setItem("javy-intro-style", String((previous + 1) % 3)); } catch {}
    const introTimer = window.setTimeout(() => setShowIntro(false), 1450);
    return () => window.clearTimeout(introTimer);
  },[]);
  useEffect(()=>{
    try {
      let stableGuestId = localStorage.getItem("javy-guest-id") || "";
      if (!stableGuestId) { stableGuestId = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : "guest-" + Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem("javy-guest-id", stableGuestId); }
      setGuestId(stableGuestId);
      const saved = localStorage.getItem("javy-chats");
      const parsed: Chat[] = saved ? JSON.parse(saved) : [];
      setChats(parsed); if(parsed.length) setActiveId(parsed[0].id);
      const t = localStorage.getItem("javy-theme") || "system"; setTheme(t);
      const savedModel=localStorage.getItem("javy-model")||"";
      setModel(savedModel==="openai/gpt-oss-20b"?"javy-beta":MODELS.includes(savedModel)?savedModel:"javy");
      setPrompt(localStorage.getItem("javy-prompt") || DEFAULT_PROMPT);
      setMemory(localStorage.getItem("javy-memory-v1") || "");
    } catch {}
  },[]);
  useEffect(()=>{ const safeChats=chats.map(c=>({...c,messages:c.messages.map(m=>({...m,attachments:m.attachments?.map(({name,type,size})=>({name,type,size}))}))}));localStorage.setItem("javy-chats",JSON.stringify(safeChats)); },[chats]);
  useEffect(()=>{
    const apply=()=>{const active=theme==="dark" || (theme==="system" && window.matchMedia("(prefers-color-scheme: dark)").matches);setDark(active);document.documentElement.classList.toggle("dark",active);document.body.classList.toggle("dark",active);};
    apply(); const mq=window.matchMedia("(prefers-color-scheme: dark)"); mq.addEventListener("change",apply); return ()=>mq.removeEventListener("change",apply);
  },[theme]);
  useEffect(()=>{ bottomRef.current?.scrollIntoView({behavior:"smooth"}); },[messages,busy]);
  useEffect(()=>()=>{ if(typeof window!=="undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel(); },[]);

  function addSelectedFiles(incoming: File[]) {
    const supported = incoming.filter(file => {
      const ext = file.name.toLowerCase().split(".").pop() || "";
      const valid = ["jpg","jpeg","png","webp","pdf","docx","txt","md","csv"].includes(ext);
      if (!valid) setError(file.name + " formati qo‘llab-quvvatlanmaydi. JPG, PNG, WEBP, PDF, DOCX, TXT, MD yoki CSV tanlang.");
      return valid;
    });
    const small = supported.filter(file => file.size <= 2 * 1024 * 1024);
    if (small.length !== supported.length) setError("Har bir biriktirma 2 MB dan kichik bo‘lishi kerak.");
    const merged = [...files, ...small].slice(0, 3);
    if (merged.length < files.length + small.length) setError("Bir xabarga ko‘pi bilan 3 ta fayl biriktirish mumkin.");
    if (merged.reduce((sum, file) => sum + file.size, 0) > 2_500_000) { setError("Bir xabardagi barcha fayllar jami 2.5 MB dan oshmasin."); return; }
    setFiles(merged); setAttachMenuOpen(false);
  }
  function formatFileSize(bytes: number) { return bytes < 1024 * 1024 ? Math.max(1, Math.round(bytes / 1024)) + " KB" : (bytes / (1024 * 1024)).toFixed(1) + " MB"; }

  function localHourlyUsage() { try { const bucket = Math.floor(Date.now() / 3_600_000); return Number(localStorage.getItem("javy-hourly-usage-" + bucket) || 0); } catch { return 0; } }
  function bumpLocalHourlyUsage() { try { const bucket = Math.floor(Date.now() / 3_600_000); const key = "javy-hourly-usage-" + bucket; const next = Math.min(50, Number(localStorage.getItem(key) || 0) + 1); localStorage.setItem(key, String(next)); return next; } catch { return 0; } }

  async function refreshUsage(chatOverride?: Chat) {
    try {
      const currentChat = chatOverride || active;
      const chatUsed = currentChat?.messages.filter(m => m.role === "user").length || 0;
      const response = await fetch("/api/usage?guestId=" + encodeURIComponent(guestId) + "&guestName=" + encodeURIComponent(localStorage.getItem("javy-guest-name") || "") + "&chatUsed=" + chatUsed + "&localHourlyUsed=" + localHourlyUsage(), { cache: "no-store" });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        const requestId = data.requestId || response.headers.get("x-request-id");
        setUsageError((data.error || "Foydalanish ma’lumotini yuklab bo‘lmadi.") + (requestId ? " (ID: " + requestId + ")" : ""));
        return;
      }
      const data = await response.json();
      setUsage(data.usage || null);
      setUsageStorage(data.storage || "local");
      setUsageError("");
    } catch {
      setUsageError("Foydalanish ma’lumotini yuklab bo‘lmadi. Internet aloqasini tekshiring.");
    }
  }
  useEffect(() => { if (settings && guestId) void refreshUsage(); }, [settings, guestId, activeId]);
  function updateChat(id:string, fn:(c:Chat)=>Chat) { setChats(prev=>prev.map(c=>c.id===id?fn(c):c)); }
  function newChat() { const c={id:uid(),title:"Yangi chat",messages:[],updatedAt:Date.now()}; setChats(p=>[c,...p]);setActiveId(c.id);setInput("");setError("");setSidebar(false); }
  function removeChat(id:string) { const next=chats.filter(c=>c.id!==id);setChats(next);if(activeId===id)setActiveId(next[0]?.id||""); }
  function renameChat(c:Chat) { const title=window.prompt("Chat nomi",c.title);if(title?.trim())updateChat(c.id,x=>({...x,title:title.trim()})); }
  function beginMessageEdit(index:number){const message=messages[index];if(!message||message.role!=="user")return;setInput(message.content);updateChat(activeId,c=>({...c,messages:c.messages.slice(0,index),updatedAt:Date.now()}));setMessageMenu(null);setSelectedMessages([]);requestAnimationFrame(()=>inputRef.current?.focus());}
  function startLongPress(callback:()=>void){if(pressTimer.current)clearTimeout(pressTimer.current);pressTimer.current=setTimeout(callback,520);}
  function cancelLongPress(){if(pressTimer.current){clearTimeout(pressTimer.current);pressTimer.current=null;}}
  function toggleReadAloud(index:number,text:string){
    if(!("speechSynthesis" in window) || typeof SpeechSynthesisUtterance==="undefined"){setError("Bu brauzerda ovoz chiqarib o‘qish mavjud emas. Chrome brauzerini yangilang.");return;}
    const synth=window.speechSynthesis;
    if(speakingIndex===index){speechRunRef.current++;synth.cancel();setSpeakingIndex(null);return;}
    speechRunRef.current++;
    const run=speechRunRef.current;
    synth.cancel();
    setError("");
    setSpeakingIndex(index);
    const normalized=text.replace(/\s+/g," ").trim();
    if(!normalized){setSpeakingIndex(null);return;}
    const chunks:string[]=[];
    let part="";
    for(const sentence of normalized.match(/[^.!?。！？]+[.!?。！？]?/g)||[normalized]){
      for(const word of sentence.trim().split(/\s+/)){
        if((part+" "+word).trim().length>220&&part){chunks.push(part);part=word;}
        else part=(part+" "+word).trim();
      }
      if(part&&/[.!?。！？]$/.test(sentence.trim())){chunks.push(part);part="";}
    }
    if(part)chunks.push(part);
    const isUzbek=/[ўқғҳ]/i.test(normalized)||/[oOgG][’‘ʻʼ']/i.test(normalized)||/[ʻʼ‘’]/.test(normalized);
    const language=isUzbek?"uz-UZ":/[а-яё]/i.test(normalized)?"ru-RU":(navigator.language||"en-US");
    let finished=false;
    const finish=(message?:string)=>{
      if(finished||speechRunRef.current!==run)return;
      finished=true;setSpeakingIndex(null);if(message)setError(message);
    };
    let position=0;
    const voices=synth.getVoices();
    const base=language.split("-")[0].toLowerCase();
    const voice=voices.find(v=>v.lang.toLowerCase()===language.toLowerCase())
      ||voices.find(v=>v.lang.toLowerCase().startsWith(base+"-"))
      ||voices.find(v=>v.default)
      ||voices[0]
      ||null;
    const speakNext=()=>{
      if(speechRunRef.current!==run||finished)return;
      if(position>=chunks.length){finish();return;}
      const utterance=new SpeechSynthesisUtterance(chunks[position++]);
      utterance.lang=voice?.lang||language;
      if(voice)utterance.voice=voice;
      utterance.rate=0.92;utterance.pitch=1;
      utterance.onend=()=>{if(speechRunRef.current===run)window.setTimeout(speakNext,80);};
      utterance.onerror=(event)=>{
        if(speechRunRef.current!==run)return;
        if(event.error==="canceled"||event.error==="interrupted"){finish();return;}
        finish(event.error==="not-allowed"
          ?"Ovoz ijrosiga ruxsat berilmadi. Sahifani qayta ochib urinib ko‘ring."
          :event.error==="language-unavailable"||event.error==="voice-unavailable"
            ?"Telefoningizda mos ovoz paketi topilmadi. Android sozlamalarida Text-to-speech ovozlarini tekshiring."
            :"Ovoz xizmati javob bermadi. Android sozlamalaridagi Text-to-speech / Speech Services xizmatini tekshiring.");
      };
      try{synth.speak(utterance);}catch{finish("Ovoz xizmatini ishga tushirib bo‘lmadi. Chrome va Android Speech Services'ni yangilang.");}
    };
    // Start the first utterance directly in the tap handler; delayed starts can be blocked on mobile.
    speakNext();
  }
  function rateMessage(index:number,rating:"up"|"down"){updateChat(activeId,c=>({...c,messages:c.messages.map((m,j)=>j===index?{...m,feedback:m.feedback===rating?undefined:rating}:m),updatedAt:Date.now()}));}

  function detectCreateRequest(text: string): CreateRequest | null {
    const normalized = text.toLocaleLowerCase("uz").trim();
    const asksToCreate = /(yarat\w*|yas\w*|chiz\w*|generat\w*|yoz(?:ib)?\s*ber\w*|yoz\w*|tayyorla\w*|tuz\w*\s*ber|generate|draw|design|create|make|сгенерир\w*|нарису\w*|создай|сделай|подготовь)/i.test(normalized);
    // Route explicit visual-creation requests to the image tool, not ordinary image discussion.
    const imageObject = /(?:rasm\w*|surat\w*|avatar\w*|logo\w*|poster\w*|wallpaper\w*|fon\w*|banner\w*|thumbnail\w*|cover\w*|ikonka\w*|icon\w*|illustratsiya\w*|chizma\w*|image\w*|picture\w*|illustration\w*|иллюстрац\w*|картинк\w*)/i.test(normalized);
    const asksToViewOrAnalyze = /(rasm\w*\s*(haqida|to['’ʻ]?g['’ʻ]?risida|tahlil|tushuntir|tarjima|ko['’ʻ]?rsat|topib|qidir|ichida|dagi)|surat\w*\s*(haqida|tahlil|tasvirla)|what does.*image|describe.*image|analy[sz]e.*image)/i.test(normalized);
    const explicitImageAction = /(?:rasm|surat|avatar|logo|poster|wallpaper|banner|illustratsiya|chizma|image|picture|illustration|картинк\w*|нарису\w*).{0,70}(?:yarat|yas|chiz|generat|tayyorla|create|draw|generate|design|make|сгенерир|создай|сделай)|(?:yarat|yas|chiz|generat|tayyorla|create|draw|generate|design|make|сгенерир|создай|сделай).{0,70}(?:rasm|surat|avatar|logo|poster|wallpaper|banner|illustratsiya|chizma|image|picture|illustration|картинк\w*)/i.test(normalized);
    if (imageObject && asksToCreate && explicitImageAction && !asksToViewOrAnalyze) {
      return { id: uid(), mode: "image", prompt: text.trim() };
    }
    const fileObject = /\b(fayl\w*|hujjat\w*|document|file|pdf|docx|word|excel|xlsx|csv|json|html|markdown|txt|rezyume|резюме|cv|hisobot|report|referat|prezentatsiya|presentation|slayd|slides|\.txt|\.md)\b/i.test(normalized);
    if (fileObject && asksToCreate && !/(fayl\w*|hujjat\w*)\s*(och|o['’ʻ]?qi|tahlil|ko['’ʻ]?r|o‘qib)/i.test(normalized)) {
      const format = /\b(pdf|\.pdf|pdf format)\b/i.test(normalized) ? "pdf" : /\b(docx|word|rezyume|резюме|cv)\b/i.test(normalized) ? "docx" : /\b(excel|xlsx|csv|jadval|spreadsheet)\b/i.test(normalized) ? "csv" : /\b(json)\b/i.test(normalized) ? "json" : /\b(html|veb.?sahifa|web.?page|sayt)\b/i.test(normalized) ? "html" : /\b(md|markdown)\b|\.md\b/i.test(normalized) ? "md" : "txt";
      return { id: uid(), mode: "file", prompt: text.trim(), format };
    }
    return null;
  }
  async function sendMessage(text=input, retry=false) {
    const value=text.trim(); if((!value && files.length===0) || busy)return;
    if (!retry && value && files.length === 0) {
      const create = detectCreateRequest(value);
      if (create) {
        let chat = active;
        if (!chat) {
          chat = { id: uid(), title: value.slice(0, 42), messages: [], updatedAt: Date.now() };
          setChats(prev => [chat!, ...prev]);
          setActiveId(chat.id);
        }
        if (chat.messages.filter(m => m.role === "user").length >= 30) {
          setError("Bu chatdagi 30 ta xabar limiti tugadi. Yangi chat ochib davom eting.");
          return;
        }
        const id = chat.id;
        updateChat(id, c => ({
          ...c,
          title: c.messages.length === 0 ? value.slice(0, 42) : c.title,
          messages: [...c.messages, { role: "user", content: value }, { role: "assistant", content: "", artifact: create }],
          updatedAt: Date.now(),
        }));
        setInput("");
        if (inputRef.current) { inputRef.current.style.height = "24px"; inputRef.current.scrollTop = 0; }
        setError("");
        return;
      }
    }
    let chat=active;
    if(!chat){chat={id:uid(),title:(value || files[0]?.name || "Fayl tahlili").slice(0,42),messages:[],updatedAt:Date.now()};setChats(p=>[chat!,...p]);setActiveId(chat.id);}
    const id=chat.id;
    if (!retry && chat.messages.filter(m => m.role === "user").length >= 30) { setError("Bu chatdagi 30 ta xabar limiti tugadi. Yangi chat ochib davom eting."); return; }
    const prior=retry?chat.messages.slice(0,-1):chat.messages;
    const pickedFiles = retry ? [] : files;
    let filePayload: Attachment[] = [];
    try { filePayload = await Promise.all(pickedFiles.map(async file=>({name:file.name,type:file.type||"application/octet-stream",size:file.size,data:await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(new Error("Faylni o‘qib bo‘lmadi."));reader.readAsDataURL(file);})}))); }
    catch { setError("Faylni o‘qib bo‘lmadi. Qayta biriktirib ko‘ring."); return; }
    const next=retry?prior:[...prior,{role:"user" as const,content:value || "Iltimos, biriktirilgan fayl(lar)ni tahlil qil.",...(filePayload.length?{attachments:filePayload}: {})}];
    updateChat(id,c=>({...c,title:c.messages.length===0?value.slice(0,42)+(value.length>42?"…": ""):c.title,messages:[...next,{role:"assistant",content:""}],updatedAt:Date.now()}));
    setInput("");if(inputRef.current){inputRef.current.style.height="24px";inputRef.current.scrollTop=0;}setFiles([]);setError("");setBusy(true);const hasImage=filePayload.some(isImageFile);setAnalyzingImage(hasImage);const expectsSearch=/internet|web\s+search|search the web|qidir\w*|qid\w*|izla\w*|topib\s+ber|latest|today|news|yangilik|bugun|hozir|qachon|qayer|qancha|kim\b|nima\b|qanday|\?|202[4-9]|20[3-9]\d/i.test(value);setSearching(expectsSearch);
    const controller=new AbortController();abortRef.current=controller;
    let activeRequestId = "";
    try {
      const localHourlyUsed = bumpLocalHourlyUsage();
      const response=await fetch("/api/chat",{method:"POST",headers:{"Content-Type":"application/json"},signal:controller.signal,body:JSON.stringify({messages:next.map((m:any)=>({role:m.role,content:m.content})),attachments:filePayload,model,systemPrompt:prompt,memory,guestName:localStorage.getItem("javy-guest-name")||"",guestId,localHourlyUsed:Math.max(0,localHourlyUsed-1)})});
      activeRequestId=response.headers.get("x-request-id")||"";
      if(!response.ok){const data=await response.json().catch(()=>({}));activeRequestId=data.requestId||activeRequestId;if(data.limitReached==="provider")setProviderLimit(true);throw new Error(data.error||"Javy serveriga ulanib bo‘lmadi. Internet aloqasini tekshirib, qayta urinib ko‘ring.");}
      if (!response.body) throw new Error("Server javob oqimini yubormadi. Birozdan keyin qayta urinib ko‘ring.");
      const reader=response.body.getReader();
      const decoder=new TextDecoder();
      let buffer="", answer="", meta:any={}, sawDone=false;
      while(true){
        const {value,done}=await reader.read();
        if(done) break;
        buffer+=decoder.decode(value,{stream:true});
        const events=buffer.split("\n\n");
        buffer=events.pop()||"";
        for(const eventText of events){
          const line=eventText.split("\n").find(line=>line.startsWith("data:"));
          if(!line) continue;
          const event=JSON.parse(line.slice(5).trim());
          if(event.type==="delta"&&typeof event.content==="string"){
            answer+=event.content;
            updateChat(id,c=>({...c,messages:c.messages.map((m,i)=>i===c.messages.length-1?{...m,content:answer}:m),updatedAt:Date.now()}));
          }else if(event.type==="done"){meta=event;sawDone=true;activeRequestId=event.requestId||activeRequestId;if(event.usage)setUsage(event.usage);}
          else if(event.type==="error"){activeRequestId=event.requestId||activeRequestId;throw new Error(event.error||"Javobni tayyorlashda xatolik yuz berdi.");}
        }
      }
      if(buffer.trim()){
        const line=buffer.split("\n").find(line=>line.startsWith("data:"));
        if(line){
          const event=JSON.parse(line.slice(5).trim());
          if(event.type==="delta"&&typeof event.content==="string"){
            answer+=event.content;
            updateChat(id,c=>({...c,messages:c.messages.map((m,i)=>i===c.messages.length-1?{...m,content:answer}:m),updatedAt:Date.now()}));
          }else if(event.type==="done"){meta=event;sawDone=true;activeRequestId=event.requestId||activeRequestId;if(event.usage)setUsage(event.usage);}
          else if(event.type==="error"){activeRequestId=event.requestId||activeRequestId;throw new Error(event.error||"Javobni tayyorlashda xatolik yuz berdi.");}
        }
      }
      if(!sawDone)throw new Error(answer?"Javob uzilib qoldi va to‘liq kelmadi. Qayta yuborib ko‘ring.":"Javy javobni yakunlay olmadi. Internetni tekshirib, qayta urinib ko‘ring.");
      const fullAnswer=cleanAssistantText(answer);
      const sources=Array.isArray(meta.sources)?meta.sources:[];
      const images=Array.isArray(meta.images)?meta.images.filter((image:any)=>typeof image.imageUrl==="string"&&/^https?:\/\//i.test(image.imageUrl)):[];
      updateChat(id,c=>({...c,messages:c.messages.map((m,i)=>i===c.messages.length-1?{...m,content:fullAnswer,sources:sources.filter((s:any)=>typeof s.url==="string"&&/^https?:\/\//i.test(s.url)).map((s:any)=>({title:s.title||s.domain||"Manba",url:s.url,domain:s.domain||new URL(s.url).hostname.replace(/^www\\./,"")})),images,searchStatus:meta.searchAttempted?(meta.searchFailed?"failed":"success"):undefined}:m),updatedAt:Date.now()}));
    } catch(e:any) { if(e.name!=="AbortError" && e.message!=="Javy limit tugadi"){const message=e.message||"Kutilmagan xatolik yuz berdi. Qayta urinib ko‘ring.";setError(activeRequestId?message+" (Murojaat ID: "+activeRequestId+")":message);} }
    finally {setBusy(false);setSearching(false);setAnalyzingImage(false);abortRef.current=null;void refreshUsage();}
  }
  function stop(){abortRef.current?.abort();setBusy(false);}
  function toggleVoice(){
    const SpeechRecognition=(window as any).SpeechRecognition||(window as any).webkitSpeechRecognition;
    if(!SpeechRecognition){setError("Bu brauzerda ovozli kiritish qo‘llab-quvvatlanmaydi.");return;}
    if(voiceListening){recognitionRef.current?.stop();return;}
    const recognition=new SpeechRecognition();
    recognition.lang="uz-UZ";
    recognition.interimResults=true;
    recognition.continuous=true;
    const base=input.trim();
    recognition.onresult=(event:any)=>{
      const transcript=Array.from(event.results).map((item:any)=>item[0]?.transcript||"").join(" ").trim();
      const next=[base,transcript].filter(Boolean).join(" ");
      setInput(next);
      requestAnimationFrame(()=>{
        const el=inputRef.current;
        if(el){el.style.height="auto";el.style.height=Math.min(el.scrollHeight,160)+"px";}
      });
    };
    recognition.onend=()=>{setVoiceListening(false);recognitionRef.current=null;};
    recognition.onerror=()=>{setVoiceListening(false);recognitionRef.current=null;setError("Ovozli kiritishda xatolik. Mikrofon ruxsatini tekshiring.");};
    recognitionRef.current=recognition;
    try{recognition.start();setVoiceListening(true);setError("");}
    catch{setVoiceListening(false);setError("Mikrofonni ishga tushirib bo‘lmadi. Qayta urinib ko‘ring.");}
  }
  function regenerate(){if(!active||busy||messages.length<2)return;const last=messages[messages.length-1];if(last.role==="assistant")sendMessage(messages[messages.length-2].content,true);}
  async function openFileViewer(file: File | Attachment) {
    const isBrowserFile = file instanceof File;
    const name = file.name;
    const extension=name.toLowerCase().split(".").pop()||"";
    const rawType = file.type || "application/octet-stream";
    const type = rawType==="application/octet-stream" ? (extension==="pdf"?"application/pdf":extension==="docx"?"application/vnd.openxmlformats-officedocument.wordprocessingml.document":["txt","md","csv"].includes(extension)?"text/plain":rawType) : rawType;
    if (!isBrowserFile && !file.data) {
      setViewer({ url: "", name, type, content: "Faylning asl nusxasi brauzer xotirasida saqlanmagan. Uni qayta biriktiring." });
      return;
    }
    if(type==="application/vnd.openxmlformats-officedocument.wordprocessingml.document" || extension==="docx"){
      try{
        const data=isBrowserFile?await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(new Error("DOCX faylni o‘qib bo‘lmadi"));reader.readAsDataURL(file);}):file.data!;
        const response=await fetch("/api/files/preview",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name,data})});
        const result=await response.json();if(!response.ok)throw new Error(result.error||"DOCX ochilmadi");
        setViewer({url:"",name,type,content:result.text||"Hujjatda matn topilmadi."});
      }catch(e){setViewer({url:"",name,type,content:e instanceof Error?e.message:"DOCX hujjatini ochib bo‘lmadi."});}
      return;
    }
    if (type.startsWith("text/") || type === "text/markdown" || type === "application/json") {
      try {
        const content = isBrowserFile ? await file.text() : await fetch(file.data!).then(response => response.text());
        setViewer({ url: "", name, type, content });
      } catch {
        setViewer({ url: "", name, type, content: "Fayl matnini ochib bo‘lmadi." });
      }
      return;
    }
    const url = isBrowserFile ? URL.createObjectURL(file) : file.data || "";
    setViewer({ url, name, type });
  }
  function closeViewer() {
    setViewer(current => {
      if (current?.url.startsWith("blob:")) URL.revokeObjectURL(current.url);
      return null;
    });
  }
  function copy(text:string){navigator.clipboard?.writeText(text);}
  function saveSettings(){localStorage.setItem("javy-model",model);localStorage.setItem("javy-prompt",prompt);localStorage.setItem("javy-memory-v1",memory.trim().slice(0,5000));setMemory(memory.trim().slice(0,5000));setSettings(false);}

  return <main className={dark?"dark":""}>
    {showIntro&&<div className={"javy-intro javy-intro-style-" + introStyle} aria-label="Javy yuklanmoqda"><div className="javy-intro-orbit"><div className="javy-intro-mark"><JavyLogo size={38}/></div></div><div className="javy-intro-name">Javy</div><div className="javy-intro-caption">AI yordamchi</div><div className="javy-intro-line"><span/></div></div>}
    {providerLimit&&<div className="fixed inset-0 z-[120] flex items-center justify-center bg-white/95 px-6 text-center backdrop-blur-sm dark:bg-[#17181c]/95">
      <div className="mx-auto flex w-full max-w-md flex-col items-center">
        <div className="mb-6 grid h-20 w-20 place-items-center rounded-3xl bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300"><Zap size={38}/></div>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-4xl">Javy limit tugadi</h1>
        <p className="mt-3 max-w-sm text-sm leading-6 text-slate-500 dark:text-slate-400">Javy AI hozircha javob bera olmayapti. Birozdan keyin qayta urinib ko'ring.</p>
        <button type="button" onClick={()=>{setProviderLimit(false);regenerate();}} className="mt-8 inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-blue-600 px-8 text-sm font-semibold text-white shadow-lg shadow-blue-600/20 transition hover:bg-blue-700 active:scale-[.98]"><RefreshCw size={17}/> Davom etish</button>
      </div>
    </div>}
    <div className="app-shell flex h-[100dvh] overflow-hidden bg-white text-slate-800 dark:bg-[#17181c] dark:text-slate-100">
      {sidebar&&<button aria-label="Close menu" className="fixed inset-0 z-[90] bg-black/50 md:hidden" onClick={()=>setSidebar(false)}/>}
      <aside className={`fixed md:relative z-[100] md:z-30 flex h-full w-[280px] shrink-0 flex-col border-r border-slate-200 bg-[#f9f9f9] p-3 transition-transform dark:border-white/10 dark:bg-[#181818] ${sidebar?"translate-x-0":"-translate-x-full md:translate-x-0"}`}>
        <div className="mb-5 flex items-center justify-between px-2 pt-2"><div className="flex items-center gap-2 text-lg font-semibold"><span className="grid h-8 w-8 place-items-center rounded-xl bg-slate-900 text-white dark:bg-white dark:text-slate-900"><JavyLogo size={18}/></span>Javy</div><button onClick={()=>setSidebar(false)} className="rounded-lg p-2 hover:bg-slate-200 dark:hover:bg-white/10 md:hidden"><X size={18}/></button></div>
        <button onClick={newChat} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm font-medium hover:bg-slate-50 dark:border-white/10 dark:bg-[#222] dark:hover:bg-white/5"><Plus size={17}/> Yangi chat</button>
        <p className="mb-2 mt-7 px-2 text-xs font-semibold uppercase tracking-wider text-slate-400">So'nggi chatlar</p>
        <div className="flex-1 space-y-1 overflow-y-auto">{chats.map(c=><div key={c.id} onContextMenu={e=>{e.preventDefault();setChatMenu({id:c.id,x:e.clientX,y:e.clientY});}} onTouchStart={()=>startLongPress(()=>{suppressChatClick.current=true;setChatMenu({id:c.id,x:24,y:Math.min(window.innerHeight-150,160)});})} onTouchEnd={cancelLongPress} onTouchMove={cancelLongPress} className={`group flex items-center gap-1 rounded-lg px-2 py-2 text-sm ${activeId===c.id?"bg-slate-200/70 dark:bg-white/10":"hover:bg-slate-200/60 dark:hover:bg-white/5"}`}><button onClick={()=>{setActiveId(c.id);setSidebar(false);}} className="min-w-0 flex-1 truncate text-left">{c.title}</button><button title="Nomini o'zgartirish" onClick={()=>renameChat(c)} className="hidden rounded p-1 text-slate-400 hover:text-current group-hover:block"><Pencil size={13}/></button><button title="O'chirish" onClick={()=>removeChat(c.id)} className="hidden rounded p-1 text-slate-400 hover:text-red-500 group-hover:block"><Trash2 size={13}/></button></div>)}</div>
        <div className="flex items-center justify-between border-t border-slate-200 pt-3 dark:border-white/10"><button onClick={()=>setSettings(true)} className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-slate-200 dark:hover:bg-white/10"><Settings2 size={17}/> Sozlamalar</button><button title="Tema" onClick={()=>{const t=dark?"light":"dark";setTheme(t);localStorage.setItem("javy-theme",t);}} className="rounded-lg p-2 hover:bg-slate-200 dark:hover:bg-white/10">{dark?<Sun size={17}/>:<Moon size={17}/>}</button></div>
      </aside>

      <section className="relative flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-100 px-4 dark:border-white/10 md:border-0"><div className="flex items-center gap-2"><button onClick={()=>setSidebar(true)} className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-white/10 md:hidden"><Menu size={20}/></button><span className="font-semibold">Javy</span></div><div className="flex items-center gap-2"><span className="hidden text-xs text-slate-400 sm:inline">{MODEL_OPTIONS.find(item=>item.id===model)?.label||"Javy"}</span><button onClick={()=>setSettings(true)} title="Profil va sozlamalar" aria-label="Profil va sozlamalar" className="grid h-8 w-8 place-items-center overflow-hidden rounded-full border border-slate-200 bg-slate-100 text-xs font-semibold hover:ring-2 hover:ring-blue-300 dark:border-white/10 dark:bg-white/10">{session?.user?.image?<img src={session.user.image} alt="" className="h-full w-full object-cover"/>:(session?.user?.name||localStorage.getItem("javy-guest-name")||"U").slice(0,1).toUpperCase()}</button><button onClick={()=>setSettings(true)} className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-white/10"><Settings2 size={18}/></button></div></header>
        <div className="flex-1 overflow-y-auto px-4 pb-5">
          {messages.length===0?<div className="mx-auto flex min-h-full max-w-3xl flex-col items-center justify-center pb-16 text-center"><div className="mb-5 grid h-14 w-14 place-items-center rounded-2xl bg-slate-900 text-white dark:bg-white dark:text-slate-900"><JavyLogo size={29}/></div><h1 className="mb-2 text-3xl font-semibold tracking-tight">Bugun nimada yordam beray?</h1><p className="mb-9 text-sm text-slate-500 dark:text-slate-400">Men Javy — savollaringizga javob berishga tayyorman.</p><div className="grid w-full max-w-2xl gap-2 sm:grid-cols-2">{suggestions.map(s=><button key={s} onClick={()=>sendMessage(s)} className="rounded-2xl border border-slate-200 p-4 text-left text-sm transition hover:bg-slate-50 dark:border-white/10 dark:hover:bg-white/5">{s}<span className="mt-2 block text-xs text-slate-400">Taklif etilgan savol ↗</span></button>)}</div></div>
          :<div className="mx-auto max-w-3xl space-y-8 py-8">{messages.map((m,i)=><article key={i} onContextMenu={m.role==="user"?e=>{e.preventDefault();setMessageMenu({index:i,x:e.clientX,y:e.clientY});}:undefined} onTouchStart={m.role==="user"?()=>startLongPress(()=>setMessageMenu({index:i,x:window.innerWidth/2,y:window.innerHeight-170})):undefined} onTouchEnd={m.role==="user"?cancelLongPress:undefined} onTouchMove={m.role==="user"?cancelLongPress:undefined} className={`message-item ${m.role==="assistant"?"assistant-message-selectable ":""}animate-fade-in flex gap-3 ${selectedMessages.includes(i)?"message-selected ":""}${m.role==="user"?"flex-row-reverse":""}`}><div className={`min-w-0 ${m.role==="user"?"w-fit max-w-full rounded-2xl bg-slate-100 px-3 py-2 dark:bg-white/10":"w-full flex-1 pt-1"}`}><div className="prose markdown-content prose-sm max-w-none break-words text-slate-800 dark:prose-invert dark:text-slate-100">{m.role==="user"&&!!m.attachments?.length&&<div className="mb-2 flex flex-wrap gap-2">{m.attachments.map((file,j)=><button key={file.name+j} onClick={()=>openFileViewer(file)} className={isImageFile(file)&&file.data?"image-message-attachment":"flex items-center gap-2 rounded-xl border border-slate-200 bg-white/80 px-3 py-2 text-xs dark:border-white/10 dark:bg-black/10"}>{isImageFile(file)&&file.data?<><img src={file.data} alt={file.name} className="h-24 max-w-[180px] rounded-lg object-cover"/><span className="sr-only">{file.name}</span></>:<><FileText size={15}/><span className="max-w-[180px] truncate">{file.name}</span></>}</button>)}</div>}{m.artifact ? <CreateTools key={m.artifact.id} request={m.artifact} /> : m.content ? <MessageMarkdown content={m.content}/> : busy&&i===messages.length-1 ? searching ? <span className="inline-flex items-center gap-2 text-sm text-slate-400" role="status" aria-label="Internetdan qidirilmoqda"><Globe size={17} className="animate-spin text-blue-500"/> Qidirilmoqda</span> : analyzingImage ? <div className="image-analysis-indicator" role="status"><span className="image-scan-icon"><Eye size={18}/><i/></span><span>Rasm tahlil qilinmoqda...</span><span className="image-scan-track"><i/></span></div> : <LoaderCircle size={19} className="animate-spin text-slate-400" role="status" aria-label="Javy javob tayyorlamoqda"/> : null}{m.role==="assistant"&&m.searchStatus&&<div className={`mt-3 inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs ${m.searchStatus==="success"?"bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300":"bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300"}`}><Globe size={13}/>{m.searchStatus==="success"?"Internetdan manbalar topildi":"Internet qidiruvi natija bermadi"}</div>}{m.role==="assistant"&&!!m.images?.length&&<section className="mt-5"><div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"><Globe size={14}/> Internetdan topilgan rasmlar</div><div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{m.images.map((image,j)=><a key={image.imageUrl+j} href={image.sourceUrl||image.imageUrl} target="_blank" rel="noopener noreferrer" className="group min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-white/10 dark:bg-white/[.03]"><img src={image.imageUrl} alt={image.title||"Topilgan rasm"} loading="lazy" referrerPolicy="no-referrer" className="h-32 w-full object-cover transition group-hover:scale-[1.02]"/><span className="block truncate px-2.5 py-2 text-xs text-slate-600 dark:text-slate-300">{image.title||image.domain||"Rasm manbasi"}</span></a>)}</div></section>}{m.role==="assistant"&&!!m.sources?.length&&<section className="mt-5 border-t border-slate-200 pt-4 dark:border-white/10"><div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"><Globe size={14}/> Foydalanilgan manbalar <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] dark:bg-white/10">{m.sources.length}</span></div><div className="grid gap-2 sm:grid-cols-2">{m.sources.map((source,j)=>{let host=source.domain;try{host=new URL(source.url).hostname.replace(/^www\./i,"");}catch{}return <a key={source.url+j} href={source.url} target="_blank" rel="noopener noreferrer" className="group flex min-w-0 items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 transition hover:border-blue-300 hover:bg-blue-50/70 dark:border-white/10 dark:bg-white/[.03] dark:hover:border-blue-400/40 dark:hover:bg-blue-500/[.08]"><span className="relative grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-white/10"><Globe size={16} className="absolute text-slate-400"/><img src={"https://www.google.com/s2/favicons?domain="+host+"&sz=64"} alt="" className="absolute h-5 w-5 bg-white object-contain" onError={e=>{e.currentTarget.style.display="none";}}/></span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-slate-800 group-hover:text-blue-700 dark:text-slate-100 dark:group-hover:text-blue-300">{source.title}</span><span className="mt-0.5 block truncate text-xs text-slate-400">{host}</span></span><span className="text-xs text-blue-600 dark:text-blue-400">↗</span></a>})}</div></section>}{busy&&i===messages.length-1&&m.content&&<span className="typing-cursor" aria-hidden="true"/>}</div>{m.role==="assistant"&&m.content&&<div className="mt-2 flex flex-wrap items-center gap-1"><button onClick={()=>copy(m.content)} title="Nusxa olish" aria-label="Nusxa olish" className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-current dark:hover:bg-white/10"><Copy size={14}/></button><button onClick={()=>toggleReadAloud(i,m.content)} title={speakingIndex===i?"O‘qishni to‘xtatish":"Ovoz chiqarib o‘qish"} aria-label={speakingIndex===i?"O‘qishni to‘xtatish":"Ovoz chiqarib o‘qish"} className={"rounded-md p-1.5 "+(speakingIndex===i?"text-blue-600 bg-blue-50 dark:bg-blue-500/10":"text-slate-400 hover:bg-slate-100 hover:text-current dark:hover:bg-white/10")}>{speakingIndex===i?<span className="reader-wave" aria-hidden="true"><i/><i/><i/><i/><i/></span>:<Volume2 size={14}/>}</button><button onClick={()=>rateMessage(i,"up")} title="Yaxshi javob" aria-label="Yaxshi javob" aria-pressed={m.feedback==="up"} className={"rounded-md p-1.5 "+(m.feedback==="up"?"text-emerald-600 bg-emerald-50 dark:bg-emerald-500/10":"text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10")}><ThumbsUp size={14}/></button><button onClick={()=>rateMessage(i,"down")} title="Yomon javob" aria-label="Yomon javob" aria-pressed={m.feedback==="down"} className={"rounded-md p-1.5 "+(m.feedback==="down"?"text-rose-600 bg-rose-50 dark:bg-rose-500/10":"text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10")}><ThumbsDown size={14}/></button>{i===messages.length-1&&!busy&&<button onClick={regenerate} title="Qayta yaratish" className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-current dark:hover:bg-white/10"><RefreshCw size={14}/></button>}</div>}</div></article>)}<div ref={bottomRef}/></div>}
          {error&&<div className="mx-auto mb-3 max-w-3xl rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">{error}</div>}
        </div>
        <div className={`composer-area ${sidebar?"hidden md:block":""}`}>
          <input ref={imageInputRef} type="file" multiple accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" className="hidden" onChange={e=>{addSelectedFiles(Array.from(e.target.files||[]));e.target.value="";}}/>
          <input ref={fileInputRef} type="file" multiple accept=".pdf,.docx,.txt,.md,.csv,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown,text/csv" className="hidden" onChange={e=>{addSelectedFiles(Array.from(e.target.files||[]));e.target.value="";}}/>
          {files.length>0&&<div className="composer-attachments">{files.map((f,i)=><div key={f.name+i} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-white/10 dark:bg-[#2b2b2b]"><button onClick={()=>openFileViewer(f)} className="flex min-w-0 items-center gap-2"><span className="truncate max-w-[150px]">{f.name}<small className="ml-1 text-slate-400">{formatFileSize(f.size)}</small></span><Eye size={14}/></button><button onClick={()=>setFiles(old=>old.filter((_,j)=>j!==i))} aria-label="Faylni olib tashlash"><X size={14}/></button></div>)}</div>}
          <div className="composer-shell">
            <textarea ref={inputRef} value={input} onChange={e=>{const el=e.currentTarget;setInput(el.value);el.style.height="auto";el.style.height=Math.min(el.scrollHeight,160)+"px";}} onFocus={()=>{document.querySelector(".composer-shell")?.scrollIntoView({block:"nearest",behavior:"smooth"});}} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey&&window.matchMedia("(min-width: 641px)").matches){e.preventDefault();sendMessage();}}} placeholder="Javy'ga xabar yuboring..." rows={1} className="chat-input" />
            <div className="composer-toolbar">
              <div className="relative"><button type="button" onClick={()=>setAttachMenuOpen(v=>!v)} title="Biriktirish" aria-label="Biriktirish" aria-expanded={attachMenuOpen} className={"composer-icon transition-transform "+(attachMenuOpen?"rotate-45 bg-slate-200 dark:bg-white/10":"")}><Plus size={21}/></button>{attachMenuOpen&&<><button className="fixed inset-0 z-30 cursor-default" aria-label="Panelni yopish" onClick={()=>setAttachMenuOpen(false)}/><div className="attachment-popover absolute bottom-[calc(100%+12px)] left-0 z-40 w-48 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl dark:border-white/10 dark:bg-[#25262b]"><button type="button" onClick={()=>imageInputRef.current?.click()} className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm hover:bg-slate-100 dark:hover:bg-white/10"><span className="grid h-9 w-9 place-items-center rounded-xl bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300"><ImageIcon size={18}/></span><span className="text-left"><strong className="block font-medium">Rasm</strong><small className="text-xs text-slate-500">Galereya yoki kamera</small></span></button><button type="button" onClick={()=>fileInputRef.current?.click()} className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm hover:bg-slate-100 dark:hover:bg-white/10"><span className="grid h-9 w-9 place-items-center rounded-xl bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300"><FileText size={18}/></span><span className="text-left"><strong className="block font-medium">Hujjat</strong><small className="text-xs text-slate-500">PDF, Word, TXT, MD, CSV</small></span></button></div></>}</div>
              <div className="composer-toolbar-right">
                <button type="button" onClick={toggleVoice} title={voiceListening?"Yozishni pauza qilish va matnni olish":"Ovoz bilan yozish"} aria-label={voiceListening?"Yozishni pauza qilish":"Ovoz bilan yozish"} aria-pressed={voiceListening} className={"composer-icon voice-control "+(voiceListening?"is-listening":"")}>{voiceListening?<><span className="voice-wave" aria-hidden="true"><i/><i/><i/><i/><i/></span><Pause size={16} fill="currentColor"/></>:<Mic size={19}/>}</button>
                <button aria-label={busy?"To‘xtatish":"Yuborish"} title={busy?"To‘xtatish":"Yuborish"} disabled={!busy&&!input.trim()&&!files.length} onClick={()=>busy?stop():sendMessage()} className="send-action">{busy?<Square size={14} fill="currentColor"/>:<ArrowUp size={21}/>}</button>
              </div>
            </div>
          </div>
          <p className="composer-disclaimer">Javy xato qilishi mumkin. Muhim ma'lumotlarni tekshirib oling.</p>
        </div>
      </section>
    </div>
    {messageMenu&&<><button className="fixed inset-0 z-[70] cursor-default" aria-label="Menyuni yopish" onClick={()=>setMessageMenu(null)}/><div className="javy-context-menu fixed z-[71]" style={{left:Math.max(8,Math.min(messageMenu.x,window.innerWidth-208)),top:Math.max(8,Math.min(messageMenu.y,window.innerHeight-190))}}><button onClick={()=>{copy(messages[messageMenu.index]?.content||"");setMessageMenu(null);}}><Copy size={16}/> Copy message</button><button onClick={()=>{setSelectedMessages(old=>old.includes(messageMenu.index)?old.filter(x=>x!==messageMenu.index):[...old,messageMenu.index]);setMessageMenu(null);}}><span className="javy-menu-square"/> {selectedMessages.includes(messageMenu.index)?"Deselect message":"Select message"}</button>{messages[messageMenu.index]?.role==="user"&&<button onClick={()=>beginMessageEdit(messageMenu.index)}><Pencil size={16}/> Edit message</button>}</div></>}
    {chatMenu&&<><button className="fixed inset-0 z-[70] cursor-default" aria-label="Chat menyusini yopish" onClick={()=>setChatMenu(null)}/><div className="javy-context-menu fixed z-[71]" style={{left:Math.max(8,Math.min(chatMenu.x,window.innerWidth-208)),top:Math.max(8,Math.min(chatMenu.y,window.innerHeight-140))}}><button onClick={()=>{const chat=chats.find(c=>c.id===chatMenu.id);if(chat)renameChat(chat);setChatMenu(null);}}><Pencil size={16}/> Edit chat</button><button className="!text-red-500" onClick={()=>{removeChat(chatMenu.id);setChatMenu(null);}}><Trash2 size={16}/> Delete chat</button></div></>}
    {viewer&&<div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-3" onMouseDown={e=>{if(e.target===e.currentTarget)closeViewer();}}><div className="viewer-modal flex max-h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white dark:bg-[#202127]"><div className="flex items-center justify-between border-b border-slate-200 p-3 dark:border-white/10"><span className="truncate text-sm font-medium">{viewer.name}</span><button onClick={()=>closeViewer()} className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-white/10"><X size={18}/></button></div><div className="min-h-0 flex-1 overflow-auto bg-slate-50 p-3 dark:bg-[#15161a]">{viewer.type.startsWith("image/")&&viewer.url?<img src={viewer.url} alt={viewer.name} className="mx-auto max-h-[78dvh] max-w-full rounded-lg object-contain"/>:viewer.type==="application/pdf"&&viewer.url?<PdfCanvasViewer url={viewer.url}/>:viewer.content!==undefined?<pre className="mx-auto max-w-4xl whitespace-pre-wrap break-words rounded-xl border border-slate-200 bg-white p-4 text-sm leading-7 text-slate-800 shadow-sm dark:border-white/10 dark:bg-[#202127] dark:text-slate-100">{viewer.content}</pre>:<div className="mx-auto max-w-md rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500 dark:border-white/15 dark:text-slate-400">Bu faylning ko‘rish ma’lumoti mavjud emas. Uni qayta biriktiring.</div>}</div></div></div>}{settings&&<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onMouseDown={e=>{if(e.target===e.currentTarget)setSettings(false);}}><div role="dialog" aria-modal="true" aria-labelledby="settings-title" className="settings-panel w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl dark:border-white/10 dark:bg-[#202127]"><div className="mb-5 flex items-center justify-between"><h2 id="settings-title" className="text-lg font-semibold">Profil va sozlamalar</h2><button onClick={()=>setSettings(false)} className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-white/10"><X size={19}/></button></div><section className="usage-card mb-5 rounded-2xl border border-blue-200/70 bg-gradient-to-br from-blue-50 to-indigo-50 p-4 dark:border-blue-400/20 dark:from-blue-500/[.10] dark:to-indigo-500/[.08]">
  <div className="mb-3 flex items-center justify-between"><div className="flex items-center gap-2 text-sm font-semibold"><Gauge size={16} className="text-blue-600 dark:text-blue-300"/> Foydalanish limiti</div><span className="rounded-full bg-white/80 px-2 py-1 text-[10px] font-semibold text-blue-700 dark:bg-white/10 dark:text-blue-200">{usage?.admin ? "Cheksiz" : "Soatlik"}</span></div>
  {usage?.admin ? <p className="text-sm text-slate-600 dark:text-slate-300">Admin hisobida limit yo‘q.</p> : <>
    <div className="mb-1 flex items-center justify-between text-xs"><span className="text-slate-600 dark:text-slate-300">Soatlik so‘rovlar</span><strong className="tabular-nums">{usage ? usage.hourlyRemaining : "—"} / 50 qoldi</strong></div>
    <div className="usage-track"><span style={{width: ((usage?.hourlyUsed || 0) / 50 * 100) + "%"}}/></div>
    <div className="mb-1 mt-4 flex items-center justify-between text-xs"><span className="text-slate-600 dark:text-slate-300">Joriy chat</span><strong className="tabular-nums">{usage ? usage.chatRemaining : "—"} / 30 qoldi</strong></div>
    <div className="usage-track"><span className="chat-fill" style={{width: ((usage?.chatUsed || 0) / 30 * 100) + "%"}}/></div>
    <p className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400"><Zap size={12}/> 50 ta so‘rov har soat boshida yangilanadi.</p>

  </>}
</section>{usageError&&<p role="status" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-200">{usageError}</p>}<section className="mb-6 flex items-center gap-3 rounded-2xl border border-slate-200 p-3 dark:border-white/10"><div className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-full bg-slate-100 text-sm font-semibold dark:bg-white/10">{session?.user?.image?<img src={session.user.image} alt="" className="h-full w-full object-cover"/>:<UserRound size={21}/>}</div><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{session?.user?.name||localStorage.getItem("javy-guest-name")||"Mehmon"}</p><p className="truncate text-xs text-slate-500 dark:text-slate-400">{session?.user?.email||"Mehmon rejimi"}</p></div></section><label className="mb-2 block text-sm font-medium">AI modeli</label><select value={model} onChange={e=>setModel(e.target.value)} className="settings-control mb-5 w-full rounded-xl border border-slate-200 bg-white p-3 text-sm dark:border-white/10 dark:bg-[#292c34]">{MODEL_OPTIONS.map(item=><option key={item.id} value={item.id}>{item.label} — {item.detail}</option>)}</select><div className="mb-5 rounded-xl border border-slate-200 p-3 dark:border-white/10"><div className="mb-2 flex items-center gap-2 text-sm font-semibold"><Brain size={16}/> Javy xotirasi</div><p className="mb-2 text-xs leading-5 text-slate-500 dark:text-slate-400">Javy keyingi suhbatlarda eslab qolishi kerak bo‘lgan ma’lumotlarni yozing. Bu xotira hozircha faqat shu qurilmada saqlanadi.</p><textarea value={memory} onChange={e=>setMemory(e.target.value.slice(0,5000))} rows={4} placeholder="Masalan: Men JavaScript o‘rganayapman. Javoblarni o‘zbek tilida, sodda tushuntir..." className="settings-control w-full resize-y rounded-lg border border-slate-200 bg-white p-3 text-sm outline-none dark:border-white/10 dark:bg-[#292c34]"/><div className="mt-2 flex items-center justify-between"><span className="text-[11px] text-slate-400">{memory.length}/5000</span><button type="button" onClick={()=>{setMemory("");localStorage.removeItem("javy-memory-v1");}} className="flex items-center gap-1 text-xs text-red-500"><Trash2 size={13}/> Xotirani tozalash</button></div></div><label className="mb-2 block text-sm font-medium">System prompt</label><textarea value={prompt} onChange={e=>setPrompt(e.target.value)} rows={4} className="settings-control mb-5 w-full resize-y rounded-xl border border-slate-200 bg-white p-3 text-sm outline-none focus:border-slate-400 dark:border-white/10 dark:bg-[#292c34]"/><div className="mb-5 flex items-center justify-between"><span className="text-sm font-medium">Ko'rinish</span><select value={theme} onChange={e=>{setTheme(e.target.value);localStorage.setItem("javy-theme",e.target.value);}} className="settings-control rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-white/10 dark:bg-[#292c34]"><option value="system">Tizim</option><option value="light">Yorug'</option><option value="dark">Qorong'i</option></select></div><div className="flex gap-2"><button onClick={saveSettings} className="flex-1 rounded-xl bg-slate-900 py-3 text-sm font-medium text-white hover:bg-slate-700 dark:bg-white dark:text-slate-900">Saqlash</button><button onClick={()=>{setSettings(false);if(session?.user)signOut({redirectTo:"/"});else{localStorage.removeItem("javy-guest-name");window.location.reload();}}} className="grid w-12 place-items-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/10" title="Hisobdan chiqish" aria-label="Hisobdan chiqish"><LogOut size={17}/></button></div></div></div>}
  </main>;
}
