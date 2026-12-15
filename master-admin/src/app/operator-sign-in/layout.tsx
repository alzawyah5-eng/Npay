import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./operator.css";

export const metadata: Metadata = { title: "Member sign-in | Npay" };

export default function OperatorLayout({ children }: { children: ReactNode }) {
  return children;
}
