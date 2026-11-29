"use client";

type JavyLogoProps = { size?: number; className?: string };

export default function JavyLogo({ size = 24, className = "" }: JavyLogoProps) {
  return (
    <svg aria-label="Javy AI" role="img" viewBox="110 45 160 160" width={size} height={size} className={className} xmlns="http://www.w3.org/2000/svg">
      <rect x="110" y="45" width="160" height="160" fill="#000000" />
      <path d="M257.6 106.9 A70 70 0 1 1 208.1 57.4" fill="none" stroke="#FFFFFF" strokeWidth="12" strokeLinecap="round" />
      <circle cx="190" cy="125" r="24" fill="#3B82F6" />
      <circle cx="239.5" cy="75.5" r="8" fill="#3B82F6" />
    </svg>
  );
}