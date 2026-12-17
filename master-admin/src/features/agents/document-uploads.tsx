import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { translated } from "../workspace/labels";
import { useLanguage } from "../workspace/language";
import { PdfReceipt } from "../workspace/pdf-receipt";
import { Icon } from "../workspace/ui";

export const documentFields = {
  idFront: "Emirates ID front",
  idBack: "Emirates ID back",
  tradeLicense: "Trade license",
  agreement: "Signed agent agreement",
};
export type DocumentKey = keyof typeof documentFields;
const keys = Object.keys(documentFields) as DocumentKey[];
const shortLabels = {
  idFront: ["ID front", "وجه الهوية"],
  idBack: ["ID back", "ظهر الهوية"],
  tradeLicense: ["License", "الرخصة"],
  agreement: ["Agreement", "الاتفاقية"],
} as const;
const ready = () => {};

function AttachmentPreview({
  file,
  label,
  pdf,
}: {
  file: File;
  label: string;
  pdf: boolean;
}) {
  const { t } = useLanguage();
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);
  const fail = useCallback(() => setFailed(true), []);
  useEffect(() => {
    if (pdf) return;
    const src = URL.createObjectURL(file);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [file, pdf]);
  if (failed)
    return (
      <p role="status" className="hint">
        {t(
          "Preview unavailable. Check the file or choose a replacement.",
          "تعذرت المعاينة. تحقق من الملف أو اختر ملفاً آخر.",
        )}
      </p>
    );
  if (pdf)
    return (
      <PdfReceipt file={file} label={label} onReady={ready} onError={fail} />
    );
  return (
    url && (
      <Image
        src={url}
        alt={label}
        width={640}
        height={360}
        unoptimized
        onError={fail}
      />
    )
  );
}

type Attachment = { file: File; revision: number; pdf: boolean };
type Props = {
  active: DocumentKey;
  select: (key: DocumentKey) => void;
  report: (error: string) => void;
};
export function DocumentUploads({ active, select, report }: Props) {
  const { locale, t } = useLanguage();
  const [attachments, setAttachments] = useState<
    Partial<Record<DocumentKey, Attachment>>
  >({});
  const inputs = useRef<Partial<Record<DocumentKey, HTMLInputElement | null>>>(
    {},
  );
  const revision = useRef(0);
  const index = keys.indexOf(active);
  const label = translated(documentFields[active], locale);
  const attached = attachments[active];
  const count = keys.filter((key) => attachments[key]).length;

  function changed(key: DocumentKey, input: HTMLInputElement) {
    const file = input.files?.[0];
    const mime = file?.type.toLowerCase();
    const pdf =
      mime === "application/pdf" || (!mime && /\.pdf$/i.test(file?.name ?? ""));
    const image =
      mime === "image/jpeg" ||
      mime === "image/png" ||
      (!mime && /\.(png|jpe?g)$/i.test(file?.name ?? ""));
    const valid =
      file && file.size > 0 && file.size <= 2 * 1024 * 1024 && (pdf || image);
    if (file && !valid) input.value = "";
    report(
      file && !valid
        ? t(
            "Choose a non-empty PDF, JPEG or PNG up to 2 MiB.",
            "اختر ملف PDF أو JPEG أو PNG غير فارغ حتى ٢ ميبيبايت.",
          )
        : "",
    );
    const item = valid
      ? { file, pdf, revision: ++revision.current }
      : undefined;
    setAttachments((previous) => ({ ...previous, [key]: item }));
    select(key);
  }
  return (
    <div className="attachment-gallery">
      <div
        className="attachment-switch"
        role="group"
        aria-label={t("Choose document", "اختيار المستند")}
      >
        <span
          aria-hidden="true"
          className="attachment-slider"
          style={{
            transform: `translateX(${(locale === "ar" ? -1 : 1) * index * 100}%)`,
          }}
        />
        {keys.map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={key === active}
            onClick={() => select(key)}
          >
            {t(shortLabels[key][0], shortLabels[key][1])}
            {attachments[key] && <Icon name="check" size={13} />}
          </button>
        ))}
      </div>
      {keys.map((key) => (
        <input
          key={key}
          hidden
          type="file"
          required
          name={key}
          aria-label={translated(documentFields[key], locale)}
          accept=".pdf,.jpg,.jpeg,.png"
          ref={(el) => {
            inputs.current[key] = el;
          }}
          onChange={(e) => changed(key, e.currentTarget)}
        />
      ))}
      <section
        className="attachment-card"
        aria-label={t("Document preview", "معاينة المستند")}
      >
        <div className="attachment-heading">
          <strong className="icon-label">
            <Icon name={active === "idFront" ? "frontId" : active === "idBack" ? "backId" : "attachment"} />
            {label}
          </strong>
          <small aria-live="polite">
            {t(`${count} of 4 attached`, `تم إرفاق ${count} من ٤`)}
          </small>
        </div>
        {attached ? (
          <div className="attachment-preview" key={attached.revision}>
            <AttachmentPreview
              file={attached.file}
              label={label}
              pdf={attached.pdf}
            />
          </div>
        ) : (
          <button
            type="button"
            className="attachment-empty"
            onClick={() => inputs.current[active]?.click()}
          >
            <Icon name={active === "idFront" || active === "idBack" ? "gallery" : "attachment"} size={26} />
            <strong>{t("Choose file", "اختر ملفاً")}</strong>
            <small>
              {t(
                "PDF, JPEG or PNG · Up to 2 MiB",
                "PDF أو JPEG أو PNG · حتى ٢ ميبيبايت",
              )}
            </small>
          </button>
        )}
        <div className="attachment-footer">
          {attached && (
            <div className="attachment-file">
              <span title={attached.file.name} dir="auto">
                {attached.file.name}
              </span>
              <button
                type="button"
                className="textlink"
                onClick={() => inputs.current[active]?.click()}
              >
                {t("Replace", "استبدال")}
              </button>
            </div>
          )}
          <div className="attachment-arrows">
            <button
              type="button"
              className="secondary"
              aria-label={t("Previous document", "المستند السابق")}
              disabled={index === 0}
              onClick={() => select(keys[index - 1])}
            >
              <Icon name="chevron" size={15} />
            </button>
            <button
              type="button"
              className="secondary"
              aria-label={t("Next document", "المستند التالي")}
              disabled={index === keys.length - 1}
              onClick={() => select(keys[index + 1])}
            >
              <Icon name="chevron" size={15} />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
