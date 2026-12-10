"use client";

// Site navigation: wordmark, the three pages, and the one action. Transparent over the home
// page's night sky; gains a backdrop once the reader scrolls into content.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const LINKS = [
  { href: "/", label: "The queue" },
  { href: "/check", label: "Check a project" },
  { href: "/method", label: "How sure is this" },
];

export default function SiteNav() {
  const path = usePathname();
  const [solid, setSolid] = useState(false);

  useEffect(() => {
    const onScroll = () => setSolid(path !== "/" && window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [path]);

  return (
    <header
      className={`fixed inset-x-0 top-0 z-40 transition-colors duration-300 ${
        solid ? "border-b border-rule bg-paper/95" : "bg-gradient-to-b from-paper/70 to-transparent"
      }`}
    >
      <nav className="mx-auto flex h-16 max-w-[1320px] items-center justify-between px-5 md:px-10" aria-label="Main">
        <Link href="/" className="flex items-center gap-2.5" aria-label="QueueIQ home">
          <span className="block h-2 w-2 rounded-full bg-sodium shadow-[0_0_12px_2px_rgb(246_193_119/0.6)]" />
          <span className="text-[17px] font-bold tracking-[0.02em]">QueueIQ</span>
        </Link>
        <ul className="hidden items-center gap-8 md:flex">
          {LINKS.map((l) => (
            <li key={l.href}>
              <Link
                href={l.href}
                aria-current={path === l.href ? "page" : undefined}
                className={`caps transition-colors hover:text-ink ${path === l.href ? "text-ink" : "text-muted"}`}
              >
                {l.label}
              </Link>
            </li>
          ))}
          <li>
            <a href="https://github.com/sheershh/QueueIQ" className="caps text-muted transition-colors hover:text-ink">
              Source
            </a>
          </li>
        </ul>
        <Link
          href="/check"
          className="caps rounded-full border border-ink/40 px-4 py-2 text-ink transition-colors hover:border-ink hover:bg-ink hover:text-paper md:hidden"
        >
          Check a project
        </Link>
      </nav>
    </header>
  );
}
