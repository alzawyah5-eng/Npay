"use client";
import { Icon } from "../workspace/ui";
import { NpayLoader } from "../workspace/npay-loader";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { adminRequest, type Account } from "./api";
import { stamp, useLanguage } from "../workspace/language";
import { fromDecimal } from "../workspace/model";

type Purpose = "recovery" | "activation";
type ActivationSetup = {
  wallet: { id: string; status: string; restricted: boolean } | null;
  branches: { id: string; name: string }[];
};
type Issuance = {
  id: string;
  status: "ACTIVE" | "USED" | "EXPIRED" | "REVOKED";
  purpose: Purpose;
  expiresAt: string;
  issuedAt: string;
};
type Recovery = Pick<Account, "id" | "name" | "email"> & {
  requestedAt: string;
};
type Ticket = {
  id: string;
  agent: string;
  category: string;
  reference: string | null;
};

function ReferenceForm({
  agent,
  purpose,
  refresh,
  lock,
}: {
  agent: Account | undefined;
  purpose: Purpose;
  refresh: number;
  lock: (v: boolean) => void;
}) {
  const { t, locale } = useLanguage();
  const [issuance, setIssuance] = useState<Issuance | null>(null),
    [ready, setReady] = useState(false);
  const [action, setAction] = useState<"issue" | "revoke" | null>(null),
    [checked, setChecked] = useState(false),
    [password, setPassword] = useState("");
  const [secret, setSecret] = useState<{ id: string; value: string } | null>(
      null,
    ),
    [feedback, setFeedback] = useState(""),
    [issueError, setIssueError] = useState("");
  const [loadError, setLoadError] = useState(false),
    [attempt, reload] = useState(0);
  const [passwordError, setPasswordError] = useState(false);
  const [enteringPassword, setEnteringPassword] = useState(false);
  const passField = useRef<HTMLInputElement>(null),
    referenceField = useRef<HTMLInputElement>(null);
  const busy = useRef(false);
  const agentId = agent?.id;
  const base = "agent-access/" + agentId;
  const activating = purpose === "activation";
  const [setup, setSetup] = useState<ActivationSetup | null>(null);
  const [branch, setBranch] = useState(""), [limit, setLimit] = useState("");
  useEffect(() => {
    setLimit("");
    setPassword("");
    setPasswordError(false);
    setEnteringPassword(false);
  }, [refresh]);
  useEffect(() => {
    if (enteringPassword) passField.current?.focus();
  }, [enteringPassword]);
  const minor = fromDecimal(limit);
  const allowed = !!setup && (setup.wallet
    ? setup.wallet.status === "ACTIVE" && !setup.wallet.restricted
    : !!branch && !!minor && minor.length <= 12);
  useEffect(() => {
    if (!agentId) return;
    const c = new AbortController();
    setReady(false);
    setLoadError(false);
    adminRequest<{ issuance: Issuance | null; activation?: ActivationSetup }>(
      base + "/reference" + (activating ? "?purpose=activation" : ""),
      undefined,
      c.signal,
    )
      .then((r) => {
        if (!c.signal.aborted) {
          setIssuance(r.issuance);
          setSetup(r.activation ?? null);
          const branches = r.activation?.branches ?? [];
          setBranch(old => branches.some(b => b.id === old) ? old : branches.length === 1 ? branches[0].id : "");
          setReady(true);
          setSecret((old) =>
            old?.id === r.issuance?.id && r.issuance?.status === "ACTIVE"
              ? old
              : null,
          );
        }
      })
      .catch(() => {
        if (!c.signal.aborted) {
          setSecret(null);
          setLoadError(true);
        }
      });
    return () => c.abort();
  }, [base, agentId, refresh, attempt, activating]);
  useEffect(() => {
    if (issuance?.status !== "ACTIVE") return;
    const timer = window.setTimeout(
      () => {
        setSecret(null);
        reload((v) => v + 1);
      },
      Math.max(0, Date.parse(issuance.expiresAt) - Date.now()) + 250,
    );
    return () => window.clearTimeout(timer);
  }, [issuance?.status, issuance?.expiresAt]);
  const active = issuance?.status === "ACTIVE";
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const button = (event.nativeEvent as SubmitEvent)
      .submitter as HTMLButtonElement | null;
    if (activating) return; // Activation requires an intentional click on the identity confirmation.
    void perform(button?.value === "revoke" ? "revoke" : "issue", checked);
  }
  async function perform(operation: "issue" | "revoke", identityChecked: boolean) {
    if (
      busy.current ||
      !agent ||
      !ready ||
      !password ||
      (operation === "issue" && (!identityChecked || (activating && !allowed)))
    )
      return;
    busy.current = true;
    setAction(operation);
    lock(true);
    setIssueError("");
    setPasswordError(false);
    setFeedback("");
    try {
      if (operation === "issue") {
        const result = await adminRequest<{
          reference: string;
          issuance: Issuance;
          wallet?: NonNullable<ActivationSetup["wallet"]>;
        }>(base + "/issue", {
          adminPassword: password,
          identityChecked,
          purpose,
          ...(activating && !setup?.wallet ? { branchId: branch, limitMinor: minor } : {}),
          ...(active ? { replaceId: issuance.id } : {}),
        });
        setIssuance(result.issuance);
        if (activating && result.wallet) {
          setSetup(old => old && { ...old, wallet: result.wallet! });
          setFeedback(t("Wallet active. The private activation reference is ready to copy.", "المحفظة نشطة. مرجع التفعيل الخاص جاهز للنسخ."));
        }
        setSecret({ id: result.issuance.id, value: result.reference });
      } else {
        const result = await adminRequest<{ issuance: Issuance }>(
          base + "/revoke",
          { adminPassword: password, issuanceId: issuance?.id },
        );
        setIssuance(result.issuance);
        setSecret(null);
        setFeedback(t("Reference revoked.", "تم إلغاء المرجع."));
      }
      setChecked(false);
    } catch (e) {
      const err = e as Error & { code?: string; status?: number };
      if (err.code === "ADMIN_CONFIRMATION_FAILED") {
        setPasswordError(true);
        passField.current?.focus();
      } else
        setIssueError(
          err.message ||
            t("Could not confirm the action.", "تعذر تأكيد الإجراء."),
        );
      if (err.status === 409) {
        setReady(false);
        setSecret(null);
        reload((v) => v + 1);
      }
    } finally {
      if (activating) setChecked(false);
      setPassword("");
      busy.current = false;
      setAction(null);
      lock(false);
    }
  }
  async function copy() {
    if (!secret) return;
    try {
      await navigator.clipboard.writeText(secret.value);
      setFeedback(t("Reference copied.", "تم نسخ المرجع."));
    } catch {
      referenceField.current?.focus();
      referenceField.current?.select();
      setFeedback(
        t(
          "Reference selected. Use your device’s Copy command.",
          "تم تحديد المرجع. استخدم أمر النسخ على جهازك.",
        ),
      );
    }
  }
  const statusText =
    issuance &&
    {
      ACTIVE: t("Active", "ساري"),
      USED: t("Used", "مستخدم"),
      REVOKED: t("Revoked", "ملغى"),
      EXPIRED: t("Expired", "منتهي"),
    }[issuance.status];
  return (
    <>
      {loadError && (
        <p role="alert">
          {t("Could not load reference status.", "تعذر تحميل حالة المرجع.")}{" "}
          <button type="button" onClick={() => reload((v) => v + 1)}>
            {t("Retry", "إعادة المحاولة")}
          </button>
        </p>
      )}
      {ready && issuance && (
        <p className="access-meta">
          {t("Last reference", "آخر مرجع")} ·{" "}
          {issuance.purpose === "activation"
            ? t("Activation", "تفعيل")
            : t("Recovery", "استعادة")}{" "}
          · {statusText}
          {active &&
            " · " +
              t("Expires", "ينتهي") +
              " " +
              stamp(issuance.expiresAt, locale) +
              " (Dubai)"}
        </p>
      )}
      <form className="access-form" autoComplete="off" onSubmit={submit}>
        {!!action && <NpayLoader compact label={t("Updating agent access…", "جارٍ تحديث وصول الوكيل…")} />}
        {activating && ready && setup && !setup.wallet && <>
          <label>{t("Branch", "الفرع")}
            <select aria-label={t("Branch","الفرع")} value={branch} disabled={!!action} onChange={e => setBranch(e.target.value)}>
              <option value="">{t("Select a branch", "اختر الفرع")}</option>
              {setup.branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
          <label>{t("Authorized transaction limit in AED", "حد المعاملة المعتمد بالدرهم")}
            <input type="number" name="transactionLimitAed" inputMode="decimal" min="0.01" max="9999999999.99" step="0.01" autoComplete="off"
              value={limit} disabled={!!action} onChange={e => setLimit(e.target.value)} />
          </label>
          {!setup.branches.length && <p role="alert">{t("No branch is available for this wallet.", "لا يوجد فرع متاح لهذه المحفظة.")}</p>}
          {limit && (!minor || minor.length > 12) && <p role="alert">{t("Enter a positive limit up to AED 9,999,999,999.99 with at most two decimal places.", "أدخل حداً موجباً حتى 9,999,999,999.99 درهم وبمنزلتين عشريتين كحد أقصى.")}</p>}
        </>}
        {activating && ready && setup?.wallet && <p className="hint">
          {allowed ? t("This agent already has an active wallet.", "لدى هذا الوكيل محفظة نشطة بالفعل.")
            : t("Review this wallet’s restrictions before issuing an activation reference.", "راجع قيود المحفظة قبل إصدار مرجع التفعيل.")}
        </p>}
        {!activating && <label className="access-check">
          <input
            type="checkbox"
            checked={checked}
            disabled={!!action}
            onChange={(e) => setChecked(e.target.checked)}
          />
          {t("I verified this agent’s identity.", "تحققت من هوية هذا الوكيل.")}
        </label>}
        <label>
          {t("Confirm administrator password", "تأكيد كلمة مرور المسؤول")}
          {enteringPassword ? <input
            ref={passField}
            type="password"
            required
            name="actionConfirmation"
            autoComplete="off"
            value={password}
            disabled={!!action}
            aria-invalid={passwordError}
            aria-describedby={
              passwordError ? "agent-password-error" : undefined
            }
            onChange={(e) => {
              setPassword(e.target.value);
              setPasswordError(false);
            }}
          /> : <button type="button" disabled={!agent || !ready || !!action} onClick={() => setEnteringPassword(true)}>
            {t("Enter password", "أدخل كلمة المرور")}
          </button>}
        </label>
        {passwordError && (
          <p id="agent-password-error" role="alert">
            {t(
              "Enter the password you use to sign in to this master admin dashboard.",
              "أدخل كلمة المرور التي تستخدمها لتسجيل الدخول إلى لوحة المسؤول.",
            )}
          </p>
        )}
        {issueError && <p role="alert">{issueError}</p>}
        {active && (
          <p className="hint">
            {t(
              "Replacing this reference immediately invalidates the previous one.",
              "استبدال المرجع يبطل المرجع السابق فورًا.",
            )}
          </p>
        )}
        <div className="access-buttons">
          {activating ? <label className="access-check">
            <input type="checkbox" checked={checked} disabled={!agent || !ready || !allowed || !!action || !password}
              onChange={e => { if (e.target.checked) { setChecked(true); void perform("issue", true); } }} />
            {setup?.wallet ? t("I verified this agent’s identity. Issue the activation reference.", "تحققت من هوية الوكيل. أصدر مرجع التفعيل.")
              : t("I verified this agent’s identity. Activate the wallet and issue the reference.", "تحققت من هوية الوكيل. فعّل المحفظة وأصدر المرجع.")}
          </label> : <button
            type="submit"
            value="issue"
            className="primary"
            disabled={!agent || !ready || !!action || !checked || !password}
          >
            {action === "issue"
              ? t("Issuing…", "جارٍ الإنشاء…")
              : active
                ? t("Replace private reference", "استبدال المرجع الخاص")
                : t("Issue private reference", "إنشاء مرجع خاص")}
          </button>}
          {active && (
            <button
              type="button"
              value="revoke"
              onClick={() => void perform("revoke", false)}
              disabled={!ready || !!action || !password}
            >
              {t("Revoke reference", "إلغاء المرجع")}
            </button>
          )}
        </div>
      </form>
      {ready && secret && issuance?.id === secret.id && active && (
        <div className="reference-result">
          <label>
            {t("Private reference for", "المرجع الخاص لـ")} {agent?.email}
            <input
              ref={referenceField}
              readOnly
              dir="ltr"
              value={secret.value}
              onFocus={(e) => e.currentTarget.select()}
            />
          </label>
          <p>
            {t(
              "Give this reference privately to the verified agent. In the mobile app, open",
              "سلّم المرجع للوكيل بعد التحقق من هويته. في التطبيق افتح",
            )}{" "}
            <strong>
              {purpose === "recovery"
                ? t(
                    "Recover access → I already have a recovery reference",
                    "استعادة الوصول ← لدي مرجع استعادة",
                  )
                : t("Activate account", "تفعيل الحساب")}
            </strong>
            . {t("Expires", "ينتهي")} {stamp(issuance.expiresAt, locale)}{" "}
            (Dubai).
          </p>
          <div className="access-buttons">
            <button type="button" onClick={copy}>
              {t("Copy reference", "نسخ المرجع")}
            </button>
            <button
              type="button"
              onClick={() => {
                setSecret(null);
                setFeedback("");
              }}
            >
              {t("Hide reference", "إخفاء المرجع")}
            </button>
          </div>
        </div>
      )}
      <p role="status" className="access-feedback">
        {feedback}
      </p>
    </>
  );
}

export function AgentAssistance({ agents }: { agents: Account[] }) {
  const { t, locale } = useLanguage();
  const [revision, refresh] = useState(0),
    [selected, select] = useState(""),
    [purpose, setPurpose] = useState<Purpose>("activation"),
    [locked, lock] = useState(false);
  const [queue, setQueue] = useState<{
      recovery: Recovery[];
      tickets: Ticket[];
    } | null>(null),
    [loadError, setLoadError] = useState(false);
  const [ticket, setTicket] = useState(""),
    [message, setMessage] = useState<string | null>(null),
    [detailError, setDetailError] = useState(false);
  useEffect(() => {
    const c = new AbortController();
    setLoadError(false);
    Promise.all([
      adminRequest<{ items: Recovery[] }>(
        "agent-access/recovery",
        undefined,
        c.signal,
      ),
      adminRequest<{ items: Ticket[] }>("agent-support", undefined, c.signal),
    ])
      .then(([r, s]) => {
        if (!c.signal.aborted)
          setQueue({ recovery: r.items, tickets: s.items });
      })
      .catch(() => {
        if (!c.signal.aborted) setLoadError(true);
      });
    return () => c.abort();
  }, [revision]);
  useEffect(() => {
    const c = new AbortController();
    setMessage(null);
    setDetailError(false);
    if (ticket)
      adminRequest<{ description: string }>(
        "agent-support/" + encodeURIComponent(ticket),
        undefined,
        c.signal,
      )
        .then((r) => {
          if (!c.signal.aborted) setMessage(r.description);
        })
        .catch(() => {
          if (!c.signal.aborted) setDetailError(true);
        });
    return () => c.abort();
  }, [ticket, revision]);
  const agent = agents.find((a) => a.id === selected);
  return (
    <section className="card agent-assistance">
      <div className="cardhead">
        <h2>{t("Agent access & support", "وصول الوكلاء والدعم")}</h2>
        <button disabled={locked} onClick={() => refresh((v) => v + 1)}>
          {t("Refresh", "تحديث")}
        </button>
      </div>
      {loadError && (
        <p role="alert">
          {t(
            "Could not refresh agent requests. Use Refresh to try again.",
            "تعذر تحديث الطلبات. اضغط تحديث للمحاولة.",
          )}
        </p>
      )}
      {!!queue?.recovery.length && (
        <section className="access-queue">
          <h3>{t("Recovery requests", "طلبات الاستعادة")}</h3>
          {queue.recovery.map((a) => (
            <div key={a.id}>
              <span>
                {a.name} · {a.email}
                <small>{stamp(a.requestedAt, locale)} (Dubai)</small>
              </span>
              <button
                disabled={locked}
                onClick={() => {
                  select(a.id);
                  setPurpose("recovery");
                }}
              >
                {t("Review request", "مراجعة الطلب")}
              </button>
            </div>
          ))}
        </section>
      )}
      <section className="access-panel">
        <h3>{t("Access references", "مراجع الوصول")}</h3>
        <p className="hint">
          {t(
            "Verify the agent’s identity and confirm your admin password. The private reference appears here for you to copy and give to the agent.",
            "تحقّق من هوية الوكيل وأكّد كلمة مرور المسؤول. سيظهر المرجع هنا لتنسخه وتسلّمه للوكيل.",
          )}
        </p>
        <div className="access-selectors">
          <label>
            {t("Agent", "الوكيل")}
            <select
              aria-label={t("Agent", "الوكيل")}
              value={selected}
              disabled={locked}
              onChange={(e) => select(e.target.value)}
            >
              <option value="">{t("Select agent", "حدد الوكيل")}</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} · {a.email}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("Purpose", "الغرض")}
            <select
              value={purpose}
              disabled={locked}
              onChange={(e) => setPurpose(e.target.value as Purpose)}
            >
              <option value="recovery">{t("Recovery", "استعادة")}</option>
              <option value="activation">{t("Activation", "تفعيل")}</option>
            </select>
          </label>
        </div>
        <ReferenceForm
          key={selected + "/" + purpose}
          agent={agent}
          purpose={purpose}
          refresh={revision}
          lock={lock}
        />
      </section>
      <section className="access-support">
        <h3 className="icon-label"><Icon name="contactSupport" />{t("Agent support requests", "طلبات دعم الوكلاء")}</h3>
        {!queue && !loadError && (
          <p>{<NpayLoader compact label={t("Loading requests…", "جارٍ تحميل الطلبات…")} />}</p>
        )}
        {queue && !queue.tickets.length && (
          <p className="hint">
            {t("No support requests.", "لا توجد طلبات دعم.")}
          </p>
        )}
        {queue?.tickets.map((r) => (
          <div key={r.id}>
            <button
              onClick={() => setTicket(ticket === r.id ? "" : r.id)}
              aria-expanded={ticket === r.id}
            >
              {r.agent} · {r.category} · {r.id}
            </button>
            {ticket === r.id && (
              <p>
                {r.reference && r.reference + " · "}
                {detailError
                  ? t("Could not open this request.", "تعذر فتح الطلب.")
                  : (message ?? <NpayLoader compact label={t("Loading…", "جارٍ التحميل…")} />)}
              </p>
            )}
          </div>
        ))}
      </section>
    </section>
  );
}
