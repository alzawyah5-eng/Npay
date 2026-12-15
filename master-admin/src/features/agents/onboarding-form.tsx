import { useLanguage } from "../workspace/language";
import { NpayLoader } from "../workspace/npay-loader";
import { translated } from "../workspace/labels";
import { FormEvent, useEffect, useRef, useState } from "react";
import { Account, adminRequest } from "../accounts/api";
import { DateWheelField } from "../workspace/date-wheel-field";

import {
  type AgentDraft,
  type AgentField,
  emptyFields,
  saveAgentDraft,
} from "./onboarding-draft";

const steps = [
  "Personal information",
  "Business information",
  "Document uploads",
  "Mobile sign-in",
];
const documentFields = {
  idFront: "Emirates ID front",
  idBack: "Emirates ID back",
  tradeLicense: "Trade license",
  agreement: "Signed agent agreement",
};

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
  owner: string;
  initialDraft: AgentDraft;
  onCreated: (agent: Account) => void;
  onDismiss: () => void;
};
export function OnboardingForm({
  owner,
  initialDraft,
  onCreated,
  onDismiss,
}: Props) {
  const { locale, t } = useLanguage();
  const labelFor = (text: string) => translated(text, locale);
  const dialog = useRef<HTMLDialogElement>(null);
  const stepTitle = useRef<HTMLHeadingElement>(null);
  const [draft, setDraft] = useState(initialDraft);
  const current = useRef(initialDraft);
  const { fields, step } = draft;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function update(next: AgentDraft) {
    current.current = next;
    setDraft(next);
    saveAgentDraft(owner, next);
  }
  function setStep(step: number) {
    update({ ...current.current, step });
  }
  function changeField(key: AgentField, value: string) {
    update({
      ...current.current,
      fields: { ...current.current.fields, [key]: value },
    });
  }
  function edit(input: EventTarget | null) {
    if (
      !(input instanceof HTMLInputElement) ||
      !Object.hasOwn(emptyFields, input.name)
    )
      return;
    const key = input.name as AgentField;
    const normalize = (text: string) =>
      key === "email" ? text.toLowerCase() : text.toUpperCase();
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
    changeField(key, value);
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
      if (
        Object.hasOwn(emptyFields, input.name) &&
        input.value !== current.current.fields[input.name as AgentField]
      )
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
      if (!input.reportValidity()) return;
      if (input.type === "file") {
        const file = input.files?.[0];
        if (!file || !file.size || file.size > 2 * 1024 * 1024) {
          setError(
            "Choose a non-empty file of up to 2 MiB for " +
              documentFields[input.name as keyof typeof documentFields] +
              ".",
          );
          input.focus();
          return;
        }
      }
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
      <p className="hint">
        {t("Step", "الخطوة")} {step + 1} {t("of", "من")} {steps.length}
      </p>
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
          <label>
            {labelFor("Full name")}
            <input
              name="name"
              defaultValue={initialDraft.fields.name}
              required
              maxLength={100}
            />
          </label>
          <label>
            {labelFor("Email address")}
            <input
              name="email"
              defaultValue={initialDraft.fields.email}
              type="email"
              required
              maxLength={254}
            />
          </label>
          <label>
            {labelFor("Mobile number")}
            <input
              name="mobile"
              defaultValue={initialDraft.fields.mobile}
              type="tel"
              required
              maxLength={32}
            />
          </label>
          <label>
            {labelFor("Nationality")}
            <input
              name="nationality"
              defaultValue={initialDraft.fields.nationality}
              required
              maxLength={100}
            />
          </label>
          <label>
            {labelFor("Emirates ID number")}
            <input
              name="emiratesId"
              defaultValue={initialDraft.fields.emiratesId}
              required
              maxLength={24}
              placeholder="784-0000-0000000-0"
            />
          </label>
          <label>
            {labelFor("Emirates ID expiry date")}
            <DateWheelField
              name="idExpiry"
              value={fields.idExpiry}
              onChange={(v) => changeField("idExpiry", v)}
              required
              ariaLabel={labelFor("Emirates ID expiry date")}
            />
          </label>
          <label>
            {labelFor("Address")}
            <input
              name="address"
              defaultValue={initialDraft.fields.address}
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
              defaultValue={initialDraft.fields.company}
              required
              maxLength={200}
            />
          </label>
          <label>
            {labelFor("Trade license number")}
            <input
              name="licenseNumber"
              defaultValue={initialDraft.fields.licenseNumber}
              required
              maxLength={100}
            />
          </label>
          <label>
            {labelFor("Trade license expiry date")}
            <DateWheelField
              name="licenseExpiry"
              value={fields.licenseExpiry}
              onChange={(v) => changeField("licenseExpiry", v)}
              required
              ariaLabel={labelFor("Trade license expiry date")}
            />
          </label>
          <label>
            {labelFor("Business address")}
            <input
              name="businessAddress"
              defaultValue={initialDraft.fields.businessAddress}
              required
              maxLength={500}
            />
          </label>
        </fieldset>
        <fieldset hidden={step !== 2} aria-label={steps[2]}>
          {initialDraft.step === 2 && (
            <p className="hint">
              {t(
                "Your details were restored. Select the documents again to continue.",
                "تمت استعادة التفاصيل. اختر المستندات مرة أخرى للمتابعة.",
              )}
            </p>
          )}
          <p className="hint">
            {t(
              "PDF, JPEG or PNG. Up to 2 MiB per file.",
              "PDF أو JPEG أو PNG. الحد لكل ملف ٢ ميبيبايت.",
            )}
          </p>
          {Object.entries(documentFields).map(([key, label]) => (
            <label key={key}>
              {labelFor(label)}
              <input
                type="file"
                name={key}
                accept=".pdf,.jpg,.jpeg,.png"
                required
              />
            </label>
          ))}
        </fieldset>
        <fieldset hidden={!last} aria-label={steps[3]}>
          <p className="hint">
            {t("Mobile sign-in email", "البريد لتسجيل الدخول إلى الهاتف")}:{" "}
            <strong>{fields.email}</strong>
          </p>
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
            />
          </label>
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
