"use client";
import { NpayLoader } from "./npay-loader";
import { useEffect, useRef, useState } from "react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { useLanguage } from "./language";

export function PdfReceipt({ file, label, onReady, onError }: {
  file: Blob; label?: string; onReady: () => void; onError: () => void;
}) {
  const { t } = useLanguage();
  const surface = useRef<HTMLDivElement>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [visiblePage, setVisiblePage] = useState(0);

  useEffect(() => {
    let active = true;
    let task: PDFDocumentLoadingTask | undefined;
    async function open() {
      const [lib, data] = await Promise.all([import("pdfjs-dist"), file.arrayBuffer()]);
      if (!active) return;
      const assets = location.origin + "/pdfjs/" + lib.version + "/";
      lib.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.min.mjs";
      task = lib.getDocument({ data, cMapUrl: assets + "cmaps/", standardFontDataUrl: assets + "standard_fonts/",
        wasmUrl: assets + "wasm/", iccUrl: assets + "iccs/", enableXfa: false, stopAtErrors: true });
      const doc = await task.promise;
      if (active) setPdf(doc);
    }
    void open().catch(() => { if (active) onError(); });
    return () => { active = false; if (task) void task.destroy(); };
  }, [file, onError]);

  useEffect(() => {
    const host = surface.current;
    if (!pdf || !host) return;
    let active = true;
    let render: RenderTask | undefined;
    async function draw(doc: PDFDocumentProxy, target: HTMLDivElement) {
      const page = await doc.getPage(pageNumber);
      if (!active) return;
      const bounds = page.getViewport({ scale: 1 });
      const width = Math.max(320, target.clientWidth) * Math.min(window.devicePixelRatio || 1, 2);
      const scale = Math.min(width / bounds.width, 2400 / Math.max(bounds.width, bounds.height));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      render = page.render({ canvas, viewport });
      await render.promise;
      if (active) {
        target.replaceChildren(canvas);
        setVisiblePage(pageNumber);
        onReady();
      }
    }
    void draw(pdf, host).catch(() => { if (active) onError(); });
    return () => { active = false; render?.cancel(); host.replaceChildren(); };
  }, [pdf, pageNumber, onReady, onError]);

  return <>
    <div className="receipt-sheet" ref={surface} role="img"
      aria-label={label ? label + " · " + t("Page " + pageNumber, "صفحة " + pageNumber) : t("Receipt page " + pageNumber, "صفحة الإيصال " + pageNumber)} />
    {visiblePage !== pageNumber && <small role="status">{<NpayLoader compact label={t("Opening page…", "جارٍ فتح الصفحة…")} />}</small>}
    {pdf && pdf.numPages > 1 && <div className="receipt-pages">
      <button type="button" disabled={pageNumber === 1} onClick={() => setPageNumber(n => n - 1)}>{t("Previous", "السابق")}</button>
      <span aria-live="polite">{t(`Page ${pageNumber} of ${pdf.numPages}`, `الصفحة ${pageNumber} من ${pdf.numPages}`)}</span>
      <button type="button" disabled={pageNumber === pdf.numPages} onClick={() => setPageNumber(n => n + 1)}>{t("Next", "التالي")}</button>
    </div>}
  </>;
}
