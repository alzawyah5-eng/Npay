import Link from "next/link";
import Image from "next/image";
import type { ReactNode } from "react";
import styles from "./legal.module.css";

export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className={styles.page}>
      <header><Image src="/branding/npay-agent-logo.svg" alt="Npay Agent" width={118} height={50} unoptimized /></header>
      <article><h1>{title}</h1>{children}</article>
      <nav aria-label="Npay Agent policies">
        <Link href="/privacy">Privacy policy</Link>
        <Link href="/terms">Terms and conditions</Link>
        <Link href="/delete-account">Delete account</Link>
      </nav>
    </main>
  );
}
