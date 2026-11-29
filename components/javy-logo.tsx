"use client";

type JavyLogoProps = { size?: number; className?: string };

export default function JavyLogo({ size = 24, className = "" }: JavyLogoProps) {
  return (
    <svg aria-label="Javy AI" role="img" viewBox="0 0 64 64" width={size} height={size} className={className} xmlns="http://www.w3.org/2000/svg">
      <path d="M46.8 14.7A24 24 0 1 0 51.5 38" fill="none" stroke="currentColor" strokeWidth="5.5" strokeLinecap="round" />
      <circle cx="30" cy="32" r="9.5" fill="#3B82F6" />
      <circle cx="49.5" cy="14.5" r="4.2" fill="#3B82F6" />
    </svg>
  );
}
