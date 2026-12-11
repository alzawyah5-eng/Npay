"use client";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

type Locale = "en" | "ar";
type Language = {
  locale: Locale;
  t: (en: string, ar: string) => string;
  toggle: () => void;
};
const LanguageContext = createContext<Language>({
  locale: "en",
  t: (en) => en,
  toggle: () => {},
});
export const useLanguage = () => useContext(LanguageContext);
export function LanguageProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<Locale>("en");
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem("npay-admin-language");
    } catch {}
    setLocale(
      saved === "ar" || (!saved && navigator.language.startsWith("ar"))
        ? "ar"
        : "en",
    );
  }, []);
  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
  }, [locale]);
  function toggle() {
    const value = locale === "en" ? "ar" : "en";
    setLocale(value);
    try {
      localStorage.setItem("npay-admin-language", value);
    } catch {}
  }
  return (
    <LanguageContext.Provider
      value={{ locale, t: (en, ar) => (locale === "ar" ? ar : en), toggle }}
    >
      {children}
    </LanguageContext.Provider>
  );
}
const formatters = new Map<string, Intl.DateTimeFormat>();
export function stamp(
  value: string | null | undefined,
  locale = "en",
  compact = false,
) {
  const instant = value ? Date.parse(value) : NaN;
  if (!Number.isFinite(instant)) return "—";
  const language = locale === "ar" ? "ar-AE" : "en-GB";
  const key = language + (compact ? "-date" : "-time");
  let format = formatters.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(language, {
      timeZone: "Asia/Dubai",
      day: "2-digit",
      month: "short",
      ...(compact ? {} : { hour: "2-digit", minute: "2-digit", hour12: false }),
    });
    formatters.set(key, format);
  }
  return format.format(instant);
}
