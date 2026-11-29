"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";

export default function HtmlPreviewPage() {
  const params = useParams<{ id: string }>();
  const [html, setHtml] = useState<string | null>(null);

  useEffect(() => {
    try {
      const key = "javy-html-preview-" + params.id;
      const source = sessionStorage.getItem(key);
      if (source !== null) {
        setHtml(source);
        sessionStorage.removeItem(key);
      } else {
        setHtml("");
      }
    } catch {
      setHtml("");
    }
  }, [params.id]);

  if (html === null) {
    return <main style={{ minHeight: "100dvh", display: "grid", placeItems: "center", background: "#fff", color: "#64748b", font: "14px system-ui" }}>Preview yuklanmoqda…</main>;
  }

  if (!html) {
    return <main style={{ minHeight: "100dvh", display: "grid", placeItems: "center", padding: 24, background: "#fff", color: "#475569", font: "14px system-ui", textAlign: "center" }}>HTML preview ma’lumoti topilmadi. Chatdan qayta ochib ko‘ring.</main>;
  }

  return (
    <main style={{ width: "100%", height: "100dvh", overflow: "hidden", background: "#fff" }}>
      <iframe
        title="Javy HTML preview"
        srcDoc={html}
        sandbox="allow-scripts allow-forms allow-modals allow-popups allow-downloads"
        referrerPolicy="no-referrer"
        style={{ display: "block", width: "100%", height: "100%", border: 0, background: "#fff" }}
      />
    </main>
  );
}
