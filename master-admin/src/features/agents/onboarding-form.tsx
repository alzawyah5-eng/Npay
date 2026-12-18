import { useLanguage } from "../workspace/language";
import { NpayLoader } from "../workspace/npay-loader";
import { translated } from "../workspace/labels";
import { FormEvent, useEffect, useRef, useState } from "react";
import { Account, adminRequest } from "../accounts/api";
import { DateWheelField } from "../workspace/date-wheel-field";
import { DocumentUploads, documentFields, type DocumentKey } from "./document-uploads";

const steps = [
  "Personal information",
  "Business information",
  "Document uploads",
  "Mobile sign-in",
];

function fileContent(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () =>
      reject(new Error("Could not read the selected document."));
    reader.readAsDataURL(file);
  });
}

type Props = {
  onCreated: (agent: Account) => void;
  onDismiss: () => void;
};
export function OnboardingForm({
  onCreated,
  onDismiss,
}: Props) {
  const { locale, t } = useLanguage();
  const labelFor = (text: string) => translated(text, locale);
  const dialog = useRef<HTMLDialogElement>(null);
  const stepTitle = useRef<HTMLHeadingElement>(null);
  const [step, setStep] = useState(0);
  const [activeDocument, setActiveDocument] = useState<DocumentKey>("idFront");
  const [email, setEmail] = useState("");
  const [idExpiry, setIdExpiry] = useState("");
  const [licenseExpiry, setLicenseExpiry] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function edit(input: EventTarget | null) {
    if (!(input instanceof HTMLInputElement) || !["email", "text"].includes(input.type)) return;
    const normalize = (text: string) =>
      input.type === "email" ? text.toLowerCase() : text.toUpperCase();
    const before = input.value;
    const value = normalize(before);
    if (value !== before) {
      const start = input.selectionStart,
        end = input.selectionEnd;
      input.value = value;
      if (start !== null && end !== null) {
        input.setSelectionRange(
          normalize(before.slice(0, start)).length,
          normalize(before.slice(0, end)).length,
        );
      }
    }
    if (input.type === "email") setEmail(value);
  }
  const saving = useRef(false);
  const last = step === steps.length - 1;

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  useEffect(() => {
    stepTitle.current?.focus();
  }, [step]);

  async function advance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    const form = event.currentTarget;
    setError("");
    for (const input of form.querySelectorAll<HTMLInputElement>(
      "fieldset:not([hidden]) input",
    )) {
      edit(input);
      const value = input.value.trim();
      input.setCustomValidity("");
      if (input.type === "hidden" && input.required && !value) {
        setError(
          t(
            "Choose an expiry date to continue.",
            "اختر تاريخ الانتهاء للمتابعة.",
          ),
        );
        form
          .querySelector<HTMLButtonElement>(
            "fieldset:not([hidden]) .date-wheel-trigger",
          )
          ?.focus();
        return;
      }
      if (
        input.name === "emiratesId" &&
        value &&
        !/^784\d{12}$/.test(value.replace(/[- ]/g, ""))
      ) {
        input.setCustomValidity(
          "Enter a 15-digit Emirates ID starting with 784.",
        );
      }
      if (
        input.name === "mobile" &&
        value &&
        (!/^\+?[0-9 ()-]+$/.test(value) ||
          !/^\d{7,15}$/.test(value.replace(/\D/g, "")))
      ) {
        input.setCustomValidity("Enter a valid mobile number.");
      }
      if (input.type === "file") {
        if (!input.files?.length) {
          const key = input.name as DocumentKey;
          setActiveDocument(key);
          const label = labelFor(documentFields[key]);
          setError(t("Choose a file for " + label + ".", "اختر ملفاً لـ" + label + "."));
          requestAnimationFrame(() => form.querySelector<HTMLButtonElement>(".attachment-empty")?.focus());
          return;
        }
        continue;
      }
      if (!input.reportValidity()) return;
    }
    if (!last) {
      setStep(step + 1);
      return;
    }
    const payload = new FormData(form);
    saving.current = true;
    setBusy(true);
    try {
      const documents: Record<string, string> = {};
      for (const key of Object.keys(documentFields)) {
        documents[key] = await fileContent(payload.get(key) as File);
        payload.delete(key);
      }
      const { agent } = await adminRequest<{ agent: Account }>("agent", {
        ...Object.fromEntries(payload),
        documents,
      });
      onCreated(agent);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="add-agent-title"
      className="agent-dialog"
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        if (!saving.current) onDismiss();
      }}
    >
      <div className="dialog-heading">
        <h2 id="add-agent-title">{t("Add agent", "إضافة وكيل")}</h2>
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={onDismiss}
        >
          {t("Cancel", "إلغاء")}
        </button>
      </div>
      <p className="agent-step-count">
        {t("Step", "الخطوة")} {step + 1} {t("of", "من")} {steps.length}
      </p>
      <div className="agent-step-track" aria-hidden="true">
        {steps.map((name, index) => <span key={name} data-complete={index <= step} />)}
      </div>
      <h3 ref={stepTitle} tabIndex={-1}>
        {labelFor(steps[step])}
      </h3>
      <form
        noValidate
        onSubmit={advance}
        autoComplete="off"
        onInput={(e) => {
          if (!(e.nativeEvent as InputEvent).isComposing) edit(e.target);
        }}
        onCompositionEnd={(e) => edit(e.target)}
      >
        <fieldset hidden={step !== 0} aria-label={steps[0]}>
          {process.env.NEXT_PUBLIC_NPAY_STAGING === "true" && (
            <p className="hint">{t("Staging enrollment. Use synthetic details and sample documents.", "تسجيل تجريبي. استخدم بيانات ووثائق اختبار فقط.")}</p>
          )}
          <label>
            {labelFor("Full name")}
            <input
              name="name"

              required
              maxLength={100}
            />
          </label>
          <label>
            {labelFor("Email address")}
            <input
              name="email"

              type="email"
              required
              maxLength={254}
            />
          </label>
          <label>
            {labelFor("Mobile number")}
            <input
              name="mobile"

              type="tel"
              required
              maxLength={32}
            />
          </label>
          <label>
            {labelFor("Nationality")}
            <input
              name="nationality"

              required
              maxLength={100}
            />
          </label>
          <label>
            {labelFor("Emirates ID number")}
            <input
              name="emiratesId"

              required
              maxLength={24}
              placeholder="784-0000-0000000-0"
            />
          </label>
          <label>
            {labelFor("Emirates ID expiry date")}
            <DateWheelField
              name="idExpiry"
              value={idExpiry}
              onChange={setIdExpiry}
              required
              ariaLabel={labelFor("Emirates ID expiry date")}
            />
          </label>
          <label>
            {labelFor("Address")}
            <input
              name="address"

              required
              maxLength={500}
            />
          </label>
        </fieldset>
        <fieldset hidden={step !== 1} aria-label={steps[1]}>
          <label>
            {labelFor("Company / shop name")}
            <input
              name="company"

              required
              maxLength={200}
            />
          </label>
          <label>
            {labelFor("Trade license number")}
            <input
              name="licenseNumber"

              required
              maxLength={100}
            />
          </label>
          <label>
            {labelFor("Trade license expiry date")}
            <DateWheelField
              name="licenseExpiry"
              value={licenseExpiry}
              onChange={setLicenseExpiry}
              required
              ariaLabel={labelFor("Trade license expiry date")}
            />
          </label>
          <label>
            {labelFor("Business address")}
            <input
              name="businessAddress"

              required
              maxLength={500}
            />
          </label>
        </fieldset>
        <fieldset hidden={step !== 2} aria-label={steps[2]}>
          <DocumentUploads active={activeDocument} select={setActiveDocument} report={setError} />
        </fieldset>
        <fieldset hidden={!last} aria-label={steps[3]}>
          <div className="agent-signin-email">
            <span>{t("Mobile sign-in email", "البريد لتسجيل الدخول إلى الهاتف")}</span>
            <strong dir="ltr">{email}</strong>
          </div>
          <label>
            {labelFor("Agent password")}
            <input
              name="password"
              type="password"
              minLength={8}
              maxLength={128}
              required
              readOnly={busy}
              autoComplete="new-password"
              aria-describedby="agent-password-hint"
            />
          </label>
          <small id="agent-password-hint">{t("Use at least 8 characters.", "استخدم ٨ أحرف على الأقل.")}</small>
          {process.env.NEXT_PUBLIC_NPAY_STAGING === "true" && (
            <label className="agent-synthetic-check">
              <input type="checkbox" name="syntheticConfirmation" value="confirmed" required />
              <span>{t("I confirm that all details and attachments are synthetic.", "أؤكد أن جميع البيانات والمرفقات تجريبية.")}</span>
            </label>
          )}
        </fieldset>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="step-actions">
          {step > 0 && (
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => {
                setError("");
                setStep(step - 1);
              }}
            >
              {t("Back", "رجوع")}
            </button>
          )}
          <button type="submit" className="primary" disabled={busy}>
            {busy ? (
              <NpayLoader
                compact
                label={t("Adding agent…", "جارٍ إضافة الوكيل…")}
              />
            ) : last ? (
              t("Add agent", "إضافة وكيل")
            ) : (
              t("Continue", "متابعة")
            )}
          </button>
        </div>
      </form>
    </dialog>
  );
}
