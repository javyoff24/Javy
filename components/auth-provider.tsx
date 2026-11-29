"use client";

import { useEffect, useState } from "react";
import { SessionProvider, useSession } from "next-auth/react";

function AuthGate({ children }: { children: React.ReactNode }) {
  const { data: session, status } = useSession();
  const [guestName, setGuestName] = useState("");
  const [guestInput, setGuestInput] = useState("");

  useEffect(() => {
    const saved = localStorage.getItem("javy-guest-name") || "";
    setGuestName(saved);
    setGuestInput(saved);
  }, []);

  if (status === "loading") return <main className="grid min-h-[100dvh] place-items-center bg-[#f7f8fa] text-slate-700 dark:bg-[#111318] dark:text-white"><div className="flex items-center gap-3 text-sm opacity-70"><span className="h-5 w-5 animate-spin rounded-full border-2 border-current/20 border-t-current"/>Javy tayyorlanmoqda...</div></main>;

  if (!session?.user && !guestName) return (
    <main className="auth-page">
      <div className="auth-layout">
        <section className="auth-form-panel">
          <div className="auth-form">
            <div className="auth-brand auth-mobile-brand">
              <div className="auth-brand-mark" aria-hidden="true">J</div>
              <div><p className="auth-brand-name">Javy</p><p className="auth-eyebrow">PERSONAL AI</p></div>
            </div>
            <p className="auth-eyebrow auth-section-label">JAVY AI</p>
            <h2>Xush kelibsiz</h2>
            <p className="auth-description auth-intro">Davom etish uchun ismingizni kiriting.</p>
            <div className="auth-guest">
              <label htmlFor="javy-guest-name">Ismingiz</label>
              <input id="javy-guest-name" value={guestInput} onChange={event=>setGuestInput(event.target.value)} maxLength={40} placeholder="Ismingizni kiriting" autoComplete="name"/>
              <button type="button" disabled={guestInput.trim().length<2} onClick={()=>{const name=guestInput.trim().slice(0,40);localStorage.setItem("javy-guest-name",name);setGuestName(name);}} className="auth-guest-button">Davom etish</button>
            </div>
            <p className="auth-terms">Hozircha mehmon rejimi mavjud. Google orqali kirish vaqtincha o‘chirilgan.</p>
          </div>
        </section>
      </div>
    </main>
  );

  return <>{children}</>;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  return <SessionProvider><AuthGate>{children}</AuthGate></SessionProvider>;
}
