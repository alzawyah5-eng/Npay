import type { MinorUnits } from "../../contracts.generated";
import type { IconName } from "./ui";
export const sections = [
  [
    "overview",
    "Overview",
    "نظرة عامة",
    "A snapshot of your transfer operations.",
    "ملخص عمليات التحويل.",
  ],
  [
    "agents",
    "Agents",
    "الوكلاء",
    "Manage agent accounts and onboarding.",
    "إدارة حسابات الوكلاء وتسجيلهم.",
  ],
  [
    "wallets",
    "Agent wallets",
    "محافظ الوكلاء",
    "Review available capacity, reservations and posted allocations.",
    "راجع الرصيد المتاح والحجوزات والتخصيصات المرحلة.",
  ],
  [
    "topups",
    "Top-up requests",
    "طلبات الشحن",
    "Review requests and track each allocation through posting.",
    "مراجعة الطلبات وتتبع ترحيل التخصيصات.",
  ],
  [
    "customers",
    "Customers",
    "العملاء",
    "Browse customer records and their identity review status.",
    "راجع سجلات العملاء وحالة التحقق من الهوية.",
  ],
  [
    "kyc",
    "KYC review",
    "مراجعة الهوية",
    "Review submitted evidence and record a decision.",
    "راجع الأدلة المقدمة وسجّل القرار.",
  ],
  [
    "transfers",
    "Transfers",
    "التحويلات",
    "Track transfer instructions, approvals and provider outcomes.",
    "متابعة تعليمات التحويل والموافقات والنتائج.",
  ],
  [
    "reconciliation",
    "Reconciliation",
    "المطابقة",
    "Investigate holds and compare provider observations.",
    "تحقق من الحجوزات وقارن سجلات المزود.",
  ],
  [
    "pricing",
    "Pricing & routes",
    "التسعير والمسارات",
    "Inspect corridor eligibility, pricing and exchange rates.",
    "مراجعة أهلية المسارات والتسعير وأسعار الصرف.",
  ],
  [
    "commissions",
    "Commissions",
    "العمولات",
    "Track accruals separately from agent spending capacity.",
    "تتبع العمولات المستحقة بمعزل عن رصيد الوكلاء.",
  ],
  [
    "reports",
    "Reports",
    "التقارير",
    "Download a register of the records in this workspace.",
    "تنزيل سجل المعاملات في مساحة العمل.",
  ],
  [
    "staff",
    "Staff & security",
    "الموظفون والأمان",
    "Review access and administrative activity.",
    "مراجعة صلاحيات الوصول والنشاط الإداري.",
  ],
] as const satisfies readonly (readonly [
  IconName,
  string,
  string,
  string,
  string,
])[];
export type Section = (typeof sections)[number][0];
export function readSection(): Section {
  const key = window.location.hash.slice(1).split("?")[0];
  return sections.find((s) => s[0] === key)?.[0] ?? "overview";
}
export function amount(minor: MinorUnits, currency = "AED") {
  if (!/^-?\d+$/.test(minor)) return "—";
  const value = BigInt(minor),
    digits = (value < 0n ? -value : value).toString().padStart(3, "0");
  return (
    currency +
    " " +
    (value < 0n ? "-" : "") +
    digits.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ",") +
    "." +
    digits.slice(-2)
  );
}
export function fromDecimal(input: string) {
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(input)) return null;
  const [whole, fraction = ""] = input.split(".");
  const value = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  return value > 0n ? value.toString() : null;
}
export function downloadCsv(name: string, rows: string[][]) {
  const csv = rows
    .map((row) =>
      row
        .map(
          (cell) =>
            '"' +
            (/^[\s]*[=+@-]/.test(cell) ? "'" : "") +
            cell.replace(/"/g, '""') +
            '"',
        )
        .join(","),
    )
    .join("\r\n");
  const url = URL.createObjectURL(
    new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
export type Transfer = {
  id: string;
  route: string;
  state: string;
  at: string;
  agent?: string;
  source?: string;
  receive?: string;
  fee?: string;
  reserved?: string;
};
export const tone = (status: string) =>
  /unknown|issue|held|restricted|declined|rejected|error|suspended/i.test(
    status,
  )
    ? "red"
    : /await|pending|requested|review|reserved|draft|accrued|investigating/i.test(
          status,
        )
      ? "amber"
      : /active|approved|posted|completed|verified|resolved|settled/i.test(
            status,
          )
        ? "green"
        : "neutral";
