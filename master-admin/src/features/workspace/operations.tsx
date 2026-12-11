"use client";
import { NpayLoader } from "./npay-loader";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import Image from "next/image";
import { adminRequest } from "../accounts/api";
import { Badge, DataList, Grid, Icon, Modal, type TableRow } from "./ui";
import { amount, fromDecimal, tone } from "./model";
import { stamp, useLanguage } from "./language";
import { FundingEvidence } from "./funding-evidence";
import { RequestReceipt } from "./request-receipt";

export type Section = "wallets" | "topups" | "customers" | "kyc";
type Wallet = {
  id: string;
  code: string;
  status: string;
  availableMinor: string | null;
  reservedMinor: string | null;
  limitMinor: string;
  accountId: string | null;
};
type RequestRow = {
  id: string;
  agent: string;
  status: string;
  amountMinor: string;
  version: number;
  createdAt: string;
  mobile?: boolean;
  requesterDocumentRequired?: boolean;
  receiptDigest?: string | null;
  walletAgentId?: string | null;
  allocationId?: string | null;
  journalId?: string | null;
  allocationStatus?: string | null;
  submittedAt?: string;
  rejectedAt?: string | null;
  availableActions: FundingAction[];
  reason?: string;
};
type Customer = {
  id: string;
  agent: string;
  uinSuffix: string;
  hasConsent: boolean;
  phoneVerified: boolean;
  caseId: string | null;
  status: string | null;
};
type Case = {
  id: string;
  agent: string;
  uinSuffix: string;
  status: string;
  version: number;
  validUntil: string;
  screeningClear: boolean;
  hasConsent: boolean;
  phoneVerified: boolean;
  mobileEvidence?: boolean;
  disputedFields?: string[];
  documents: string[];
  checks: string[];
};
type Item = Wallet | RequestRow | Customer | Case;
export type Page = {
  organization: string;
  items: Item[];
  nextCursor: string | null;
  treasuryMinor?: string | null;
  mobileAgents?: { id: string; name: string; walletAgentId: string | null }[];
  branches?: { id: string; name: string }[];
  recoveryRequests?: RecoveryRow[];
};
type RecoveryRow = { id: string; kind: "RECOVER"; agent: string; amountMinor: string; status: string; version: number; createdAt: string; journalId: string | null; walletAgentId: string; availableActions: string[] };
type FundingAction = "prepare" | "approve" | "post" | "reject";
function fundingLabels(t: ReturnType<typeof useLanguage>["t"], status: string) {
  return {
    prepare: t("Prepare allocation", "إعداد التخصيص"),
    approve: t("Approve allocation", "اعتماد التخصيص"),
    post: status === "POST_FAILED" ? t("Retry posting", "إعادة محاولة الترحيل") : t("Post allocation", "ترحيل التخصيص"),
    reject: t("Reject request", "رفض الطلب"),
  };
}
const register = "workspace/";
const money = (v: string | null | undefined) => (v == null ? "—" : amount(v));
const state = (v: string) => (
  <Badge tone={tone(v)}>{v.replaceAll("_", " ")}</Badge>
);

export function OperationalWorkspace({
  section, page, error, loading, read,
}: {
  section: Section;
  page: Page | null;
  error: string;
  loading: boolean;
  read: (cursor?: string) => Promise<void>;
}) {
  const { t, locale } = useLanguage();
  const [selected, select] = useState<string | null>(null);
  const [startWithTopUp, setStartWithTopUp] = useState(false);
  const [fundingAction, setFundingAction] = useState<FundingAction | null>(null);
  const [busy, save] = useState(false),
    [problem, setProblem] = useState(""),
    [notice, inform] = useState("");
  const mutation = useRef(false);
  function open(id: string | null, topUp = false, decision: FundingAction | null = null) {
    if (mutation.current) return;
    setStartWithTopUp(topUp);
    setFundingAction(decision);
    select(id);
    setProblem("");
    inform("");
  }
  async function submit(path: string, body: object, walletMovement = false) {
    if (mutation.current) return;
    mutation.current = true;
    save(true);
    setProblem("");
    try {
      const result = await adminRequest<{ status?: string }>(
        register + path,
        body,
      );
      select(null);
      const messages: Record<string, string> = {
        REQUESTED: t(
          "Request recorded. A different checker must approve it in Manage wallet.",
          "تم تسجيل الطلب. يجب أن يعتمده مراجع مستقل من إدارة المحفظة.",
        ),
        APPROVED: t(
          "Approved. Post the allocation in Manage wallet to update the balance.",
          "تم الاعتماد. رحّل التخصيص من إدارة المحفظة لتحديث الرصيد.",
        ),
        POSTED: t("Posted to the ledger.", "تم الترحيل إلى السجل."),
      };
      const fundingMessages: Record<string, string> = {
        IN_REVIEW: t("Allocation prepared. A different checker can now approve this request.", "تم إعداد التخصيص. يمكن لمراجع مستقل اعتماد الطلب الآن."),
        APPROVED: t("Allocation approved. Post it to credit the agent wallet.", "تم اعتماد التخصيص. رحّله لإضافة الرصيد إلى محفظة الوكيل."),
        POSTED: t("Allocation posted. The journal reference is in the request details.", "تم ترحيل التخصيص. مرجع القيد في تفاصيل الطلب."),
        REJECTED: t("Request rejected. The reason is saved in the request details.", "تم رفض الطلب. السبب محفوظ في تفاصيل الطلب."),
      };
      inform(
        (section === "topups" && fundingMessages[result.status ?? ""]) ||
        (walletMovement && messages[result.status ?? ""]) ||
          t("Change recorded.", "تم تسجيل التغيير."),
      );
      await read();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      mutation.current = false;
      save(false);
    }
  }
  const item = page?.items.find((i) => i.id === selected),
    wallet = item as Wallet | undefined,
    topup = item as RequestRow | undefined,
    customer = item as Customer | undefined,
    kyc = item as Case | undefined;
  const heading = {
    wallets: t("Agent capacity wallets", "محافظ الوكلاء"),
    topups: t("Top-up requests", "طلبات الشحن"),
    customers: t("Customer directory", "دليل العملاء"),
    kyc: t("Identity review queue", "قائمة مراجعة الهوية"),
  }[section];
  const yes = (v: boolean) => (v ? t("Yes", "نعم") : t("No", "لا"));
  const agents = page?.mobileAgents ?? [];
  const unenrolled = agents.filter((agent) => !agent.walletAgentId);
  let headers: string[] = [],
    rows: TableRow[] = [];
  if (page) {
    if (section === "wallets") {
      headers = [
        t("Agent", "الوكيل"),
        t("Available · AED", "متاح · درهم"),
        t("Reserved · AED", "محجوز · درهم"),
        t("Status", "الحالة"),
        t("Actions", "الإجراءات"),
      ];
      const agentNames = new Map(agents.map((agent) => [agent.id, agent.name]));
      rows = (page.items as Wallet[]).map((r) => {
        const label = (r.accountId && agentNames.get(r.accountId)) || r.code;
        return {
          key: r.id,
          match: label + " " + r.code,
          status: r.status,
          open: () => open(r.id),
          cells: [
            label,
            money(r.availableMinor),
            money(r.reservedMinor),
            state(r.status),
            <div key="actions" className="wallet-row-actions">
              {r.status === "ACTIVE" && (
                <button className="primary" onClick={() => open(r.id, true)}>
                  {t("Top up", "شحن")}
                </button>
              )}
              <button onClick={() => open(r.id)}>
                {t("Manage wallet", "إدارة المحفظة")}
              </button>
            </div>,
          ],
        };
      });
    } else if (section === "topups") {
      headers = [
        t("Request reference", "مرجع الطلب"),
        t("Agent", "الوكيل"),
        t("Amount", "المبلغ"),
        t("Status", "الحالة"),
        t("Submitted · Dubai", "أُرسل · دبي"),
        t("Actions", "الإجراءات"),
      ];
      rows = (page.items as RequestRow[]).map((r) => ({
        key: r.id,
        match: r.id + " " + r.agent,
        status: r.status,
        time: r.submittedAt ?? r.createdAt,
        open: () => open(r.id),
        cells: [
          r.id,
          r.agent,
          money(r.amountMinor),
          state(r.status),
          stamp(r.submittedAt ?? r.createdAt, locale),
          <div key="actions" className="wallet-row-actions">
            {(r.availableActions ?? []).map((action) => (
              <button key={action} className={action === "reject" ? undefined : "primary"}
                onClick={() => open(r.id, false, action)}>
                {fundingLabels(t, r.status)[action]}
              </button>
            ))}
            {!r.availableActions?.length && <button onClick={() => open(r.id)}>{t("View details", "عرض التفاصيل")}</button>}
          </div>,
        ],
      }));
    } else {
      headers = [
        t("Customer reference", "مرجع العميل"),
        t("Agent", "الوكيل"),
        t("KYC status", "حالة الهوية"),
        section === "kyc"
          ? t("ID expiry", "انتهاء الهوية")
          : t("Phone verified", "تم التحقق من الهاتف"),
      ];
      rows = (page.items as (Customer | Case)[]).map((r) => ({
        key: r.id,
        match: r.uinSuffix + " " + r.agent + " " + r.id,
        status: r.status ?? undefined,
        open: () => open(r.id),
        cells: [
          "•••• " + r.uinSuffix,
          r.agent,
          r.status ? state(r.status) : t("No case", "لا يوجد ملف"),
          "validUntil" in r ? r.validUntil : yes(r.phoneVerified),
        ],
      }));
    }
  }
  return (
    <section
      className={section === "wallets" ? "card wallet-register" : "card"}
    >
      {busy && <NpayLoader compact label={t("Saving…", "جارٍ الحفظ…")} />}
      <div className="cardhead">
        <div>
          <h2>{heading}</h2>
          {page && (
            <small>
              {t("Ledger organization", "مؤسسة السجل")} · {page.organization}
            </small>
          )}
        </div>
        <button disabled={loading || busy} onClick={() => read()}>
          <Icon name="reconciliation" />
          {t("Refresh", "تحديث")}
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {loading && (
        <p role="status">{<NpayLoader compact label={t("Loading records…", "جارٍ تحميل السجلات…")} />}</p>
      )}
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {page && (
        <>
          {section === "wallets" && (
            <>
              <DataList
                items={[
                  [
                    t("Treasury available", "رصيد الخزينة المتاح"),
                    money(page.treasuryMinor),
                  ],
                ]}
              />
              {unenrolled.length > 0 && (
                <div className="actions">
                  {unenrolled.length === 1 && (
                    <span>
                      {unenrolled[0].name} ·{" "}
                      {t("Wallet not opened", "لم تُفتح المحفظة")}
                    </span>
                  )}
                  <a href="#agents">{t("Activate wallet on the Agents page", "تفعيل المحفظة من صفحة الوكلاء")}</a>
                </div>
              )}
            </>
          )}
          <Grid
            filter
            label={heading}
            headers={headers}
            rows={rows}
            empty={t(
              "No records in this workspace",
              "لا توجد سجلات في مساحة العمل",
            )}
          />
          {section === "topups" && <section className="recovery-register" aria-labelledby="recovery-requests-heading">
            <h2 id="recovery-requests-heading">{t("Recovery requests", "طلبات الاسترداد")}</h2>
            <Grid
              filter
              label="Recovery requests"
              headers={[t("Request reference", "مرجع الطلب"), t("Agent", "الوكيل"), t("Amount", "المبلغ"), t("Status", "الحالة"), t("Submitted · Dubai", "أُرسل · دبي"), t("Actions", "الإجراءات")]}
              empty={t("No recovery requests", "لا توجد طلبات استرداد")}
              rows={(page.recoveryRequests ?? []).map((r) => ({
                key: r.id,
                match: r.id + " " + r.agent,
                status: r.status,
                time: r.createdAt,
                cells: [r.id, r.agent, money(r.amountMinor), state(r.status), stamp(r.createdAt, locale),
                  r.status === "REQUESTED" ? <button key="approve" className="primary" onClick={() => open(r.id, false, "approve")}>{t("Approve and recover", "اعتماد واسترداد")}</button> : r.journalId ?? t("View details", "عرض التفاصيل")],
              }))}
            />
            {selected && page.recoveryRequests?.some((r) => r.id === selected) && (
              <Modal title={t("Approve recovery", "اعتماد الاسترداد")} close={() => open(null)}>
                <p>{t("A different checker must approve this request. Approval moves the amount from the agent’s available wallet capacity back to Treasury in one ledger transaction.", "يجب أن يعتمد مراجع مختلف الطلب. ينقل الاعتماد المبلغ من رصيد الوكيل المتاح إلى الخزينة ضمن معاملة واحدة.")}</p>
                <OperatorField role="checker" />
                {problem && <p className="error" role="alert">{problem}</p>}
                <div className="actions">
                  <button onClick={() => open(null)}>{t("Cancel", "إلغاء")}</button>
                  <button className="primary" disabled={busy} onClick={(e) => {
                    const input = (e.currentTarget.closest(".modal") ?? e.currentTarget.parentElement)?.querySelector<HTMLInputElement>('input[name="proof"]');
                    const r = page.recoveryRequests?.find((item) => item.id === selected);
                    if (r && input?.value) void submit(`wallets/${r.walletAgentId}/allocations/${r.id}`, { action: "approve", version: r.version, operatorToken: input.value }, true);
                  }}>{t("Approve and recover", "اعتماد واسترداد")}</button>
                </div>
              </Modal>
            )}
          </section>}
          {page.nextCursor && (
            <button disabled={loading} onClick={() => read(page.nextCursor!)}>
              {t("Load more records", "تحميل المزيد")}
            </button>
          )}
        </>
      )}
      {section === "wallets" && wallet && (
        <Modal
          title={
            startWithTopUp
              ? t("Top up wallet", "شحن المحفظة")
              : t("Manage wallet", "إدارة المحفظة")
          }
          close={() => open(null)}
        >
          <DataList
            items={[
              [
                t("Agent", "الوكيل"),
                agents.find((a) => a.id === wallet.accountId)?.name ??
                  wallet.code,
              ],
              [t("Agent reference", "مرجع الوكيل"), wallet.code],
              [t("Available", "متاح"), money(wallet.availableMinor)],
              [t("Reserved", "محجوز"), money(wallet.reservedMinor)],
              [t("Transaction limit", "حد المعاملة"), money(wallet.limitMinor)],
              [t("Status", "الحالة"), wallet.status],
            ]}
          />
          <WalletActivity
            key={wallet.id}
            id={wallet.id}
            active={wallet.status === "ACTIVE"}
            startWithTopUp={startWithTopUp}
            treasuryMinor={page?.treasuryMinor}
            close={() => open(null)}
            busy={busy}
            error={problem}
            submit={submit}
          />
        </Modal>
      )}
      {section === "topups" && topup && (
        <FundingReview
          key={[topup.id, topup.version, fundingAction].join("/")}
          row={topup}
          action={fundingAction}
          choose={setFundingAction}
          reload={() => { open(null); void read(); }}
          close={() => open(null)}
          busy={busy}
          error={problem}
          submit={submit}
        />
      )}
      {section === "customers" && customer && (
        <Modal
          title={t("Customer details", "تفاصيل العميل")}
          close={() => open(null)}
        >
          <DataList
            items={[
              [
                t("Customer reference", "مرجع العميل"),
                "•••• " + customer.uinSuffix,
              ],
              [t("Assigned agent", "الوكيل"), customer.agent],
              [
                t("Consent recorded", "الموافقة مسجلة"),
                yes(customer.hasConsent),
              ],
              [t("Phone verified", "الهاتف موثق"), yes(customer.phoneVerified)],
              [t("Latest case", "أحدث ملف"), customer.caseId],
              [t("Status", "الحالة"), customer.status],
            ]}
          />
        </Modal>
      )}
      {section === "kyc" && kyc && (
        <CaseReview
          row={kyc}
          close={() => open(null)}
          busy={busy}
          error={problem}
          submit={submit}
        />
      )}
    </section>
  );
}
type CommandProps = {
  busy: boolean;
  error: string;
  close: () => void;
  submit: (
    path: string,
    body: object,
    walletMovement?: boolean,
  ) => Promise<void>;
};
function OperatorField({ role }: { role: string }) {
  const { t } = useLanguage();
  return (
    <label>
      {t("Ledger operator session", "جلسة مشغل السجل")} · {role}
      <input
        name="proof"
        type="password"
        autoComplete="off"
        required
        maxLength={512}
      />
      <small>
        {t(
          "Sign in with your own passkey and copy the five-minute session here.",
          "سجّل الدخول بمفتاح المرور الخاص بك ثم انسخ الجلسة الصالحة لخمس دقائق هنا.",
        )}
      </small>
      <a href="http://localhost:4110" target="_blank" rel="noreferrer">
        {t("Open operator sign-in", "تسجيل دخول المشغّل")}
      </a>
    </label>
  );
}
function FundingReview({
  row: r,
  action,
  choose,
  reload,
  close,
  busy,
  error,
  submit,
}: CommandProps & { row: RequestRow; action: FundingAction | null; choose: (action: FundingAction) => void; reload: () => void }) {
  const { t, locale } = useLanguage();
  const actions = r.availableActions ?? [];
  const [reviewedSnapshot, setReviewedSnapshot] = useState<string | null>(null);
  const [reviewedReceipt, setReviewedReceipt] = useState<string | null>(null);
  const needsReceipt = r.requesterDocumentRequired && action !== "reject";
  const missingReview = needsReceipt && (!r.receiptDigest || reviewedReceipt !== r.receiptDigest);
  const labels = fundingLabels(t, r.status);
  function command(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!action || !actions.includes(action) || missingReview || (action === "post" && !reviewedSnapshot)) return;
    const f = new FormData(e.currentTarget);
    void submit("topups/" + r.id + "/" + action, {
      version: r.version,
      ...(f.has("proof") ? { operatorToken: f.get("proof") } : {}),
      ...(action === "reject" ? { reason: f.get("reason") } : {}),
      ...(action === "post" ? { reviewedSnapshotId: reviewedSnapshot } : {}),
      ...(needsReceipt ? { reviewedReceiptDigest: reviewedReceipt } : {}),
    });
  }
  return (
    <Modal title={t("Top-up review", "مراجعة طلب الشحن")} close={close}>
      <DataList
        items={[
          [t("Request", "الطلب"), r.id],
          [t("Agent", "الوكيل"), r.agent],
          [t("Requested amount", "المبلغ المطلوب"), money(r.amountMinor)],
          [t("Submitted · Dubai", "أُرسل · دبي"), stamp(r.submittedAt ?? r.createdAt, locale)],
          [t("Status", "الحالة"), r.status],
          [t("Allocation", "التخصيص"), r.allocationId],
          [t("Posted journal", "القيد المرحل"), r.journalId],
          ...(r.reason
            ? [[t("Reason", "السبب"), r.reason] as [string, string]]
            : []),
          ...(r.rejectedAt ? [[t("Rejected · Dubai", "رُفض · دبي"), stamp(r.rejectedAt, locale)] as [string, string]] : []),
        ]}
      />
      {r.mobile && !r.walletAgentId && r.status === "REQUESTED" && (
        <p className="notice">
          {t(
            "Open this mobile agent’s wallet under Agent wallets before preparing an allocation.",
            "افتح محفظة الوكيل قبل إعداد التخصيص.",
          )}
          {" "}<a href="#wallets">{t("Agent wallets", "محافظ الوكلاء")}</a>
        </p>
      )}
      {r.requesterDocumentRequired && <RequestReceipt id={r.id} digest={r.receiptDigest} closed={["POSTED","REJECTED","CANCELLED"].includes(r.status)}
        confirm={Boolean(action && action !== "reject")} reviewed={reviewedReceipt} onReview={setReviewedReceipt} />}
      {!r.mobile && <FundingEvidence id={r.id} version={r.version} posting={action === "post"}
        busy={busy} reviewed={reviewedSnapshot} onReview={setReviewedSnapshot}/>}
      {!actions.length && ["IN_REVIEW","APPROVED","POST_FAILED"].includes(r.status) && (
        <p className="notice">{t("The linked allocation does not support another action. Review this request in reconciliation.", "لا يدعم التخصيص المرتبط إجراءً آخر. راجع الطلب في التسوية.")}{" "}<a href="#reconciliation">{t("Reconciliation", "التسوية")}</a></p>
      )}
      {!action && actions.length > 0 && <div className="actions">
        {actions.map(a => <button key={a} onClick={() => choose(a)}>{labels[a]}</button>)}
      </div>}
      {action && actions.includes(action) && (
        <form className="form-stack" onSubmit={command}>
          {action === "post" && <p className="notice">{t("Posting moves the approved amount from funded treasury capacity to this agent’s wallet.", "يحوّل الترحيل المبلغ المعتمد من رصيد الخزينة الممول إلى محفظة هذا الوكيل.")}</p>}
          {!(action === "reject" && r.mobile) && (
            <OperatorField
              role={
                action === "approve"
                  ? "checker"
                  : action === "prepare"
                    ? "maker"
                    : "maker / checker"
              }
            />
          )}
          {action === "reject" && (
            <label>
              {t("Rejection reason", "سبب الرفض")}
              <textarea name="reason" required maxLength={240} />
            </label>
          )}
          {error && <div><p role="alert">{error}</p><button type="button" disabled={busy} onClick={reload}>{t("Reload requests", "إعادة تحميل الطلبات")}</button></div>}
          <button disabled={busy || missingReview || (action === "post" && !reviewedSnapshot)} className="primary">
            {labels[action]}
          </button>
        </form>
      )}
    </Modal>
  );
}
function CaseReview({
  row: r,
  close,
  busy,
  error,
  submit,
}: CommandProps & { row: Case }) {
  const { t } = useLanguage(),
    today = new Date().toISOString().slice(0, 10);
  const [image, setImage] = useState<string | null>(null);
  const [profile, setProfile] = useState<Record<string,string> | null>(null);
  const [previewError, setPreviewError] = useState("");
  const [loadingSide, setLoadingSide] = useState(false);
  const proofField = useRef<HTMLInputElement>(null);
  async function preview(side: "front" | "back") {
    setImage(null); setPreviewError(""); setLoadingSide(true);
    try {
      const result = await adminRequest<{image:string;mime:string}>("workspace/kyc/"+r.id+"/mobile-document", {side,operatorToken: proofField.current?.value});
      setImage("data:"+result.mime+";base64,"+result.image);
    } catch (e) {setPreviewError(e instanceof Error ? e.message : "Preview unavailable.");}
    finally {setLoadingSide(false);}
  }
  async function loadProfile() {
    setPreviewError("");
    try { setProfile(await adminRequest<Record<string,string>>("workspace/kyc/"+r.id+"/mobile-profile", {operatorToken:proofField.current?.value})); }
    catch (e) { setPreviewError(e instanceof Error ? e.message : "Identity profile unavailable."); }
  }
  const canApprove =
    !r.disputedFields?.length && r.checks.length === 3 &&
    r.documents.length === 2 &&
    r.hasConsent &&
    r.screeningClear &&
    r.validUntil >= today;
  return (
    <Modal title={t("Identity review", "مراجعة الهوية")} close={close}>
      <DataList
        items={[
          [t("Case reference", "مرجع الملف"), r.id],
          [t("Customer", "العميل"), "•••• " + r.uinSuffix],
          [t("Status", "الحالة"), r.status],
          [t("ID expiry", "انتهاء الهوية"), r.validUntil],
          [
            t("Phone verification", "التحقق من الهاتف"),
            r.phoneVerified ? t("Verified", "موثق") : t("Pending", "قيد التحقق"),
          ],
          [
            t("Accepted document sides", "أوجه المستند المقبولة"),
            r.documents.join(", ") || "—",
          ],
          [
            t("Passed independent checks", "الفحوصات المستقلة الناجحة"),
            r.checks.join(", ") || "—",
          ],
          [
            t("Screening", "الفحص"),
            r.screeningClear
              ? t("Clear", "سليم")
              : t("Pending", "قيد المراجعة"),
          ],
        ]}
      />
      {!r.phoneVerified && (
        <p role="status">
          {t(
            "Phone verification is pending. KYC review can continue, but transfers stay locked until the customer phone is verified.",
            "التحقق من الهاتف معطل مؤقتاً. يمكن متابعة مراجعة الهوية، وتبقى التحويلات مقفلة حتى يتم التحقق من هاتف العميل.",
          )}
        </p>
      )}
      {r.mobileEvidence && <section className="form-stack">
        <button type="button" onClick={()=>void loadProfile()}>{t("Open customer identity","Customer identity")}</button>
        {profile && <DataList items={[["Legal name",profile.name],["Mobile",profile.phone],["Emirates ID",profile.emiratesId],["Nationality",profile.nationality],["Residence",profile.residence],["Date of birth",profile.dateOfBirth],["Issue date",profile.issueDate],["ID expiry",profile.expiryDate],["Address",profile.address],["Occupation",profile.occupation]]} />}
        {Boolean(r.disputedFields?.length) && <p role="status">{t("Identity fields requiring correction","حقول تختلف عن الهوية التجريبية")} · {r.disputedFields?.join(", ")}</p>}
        <h3>{t("Submitted identity documents","مستندات الهوية المرسلة")}</h3>
        <label>{t("Compliance operator session","جلسة مسؤول الامتثال")}<input ref={proofField} type="password" autoComplete="off" /></label>
        <div className="actions">{(["front","back"] as const).map(side=><button type="button" key={side} disabled={loadingSide} onClick={()=>void preview(side)}>
          {side==="front"?t("View front","عرض الوجه الأمامي"):t("View back","عرض الوجه الخلفي")}</button>)}</div>
        {loadingSide && <NpayLoader compact label={t("Opening document…", "جارٍ فتح المستند…")} />}
        {previewError && <p role="alert">{previewError}</p>}
        {image && <Image unoptimized alt={t("Customer identity document","مستند هوية تجريبي")} src={image} width="640" height="320" style={{maxWidth:"100%",height:"auto"}} />}
        <form className="form-stack" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void submit("kyc/"+r.id+"/evidence",{operatorToken:proofField.current?.value,frontPass:f.get("frontPass")==="true",backPass:f.get("backPass")==="true",governmentPass:f.get("governmentPass")==="true",amlPass:f.get("amlPass")==="true",ocrPass:f.get("ocrPass")==="true",screeningClear:f.get("screeningClear")==="true",reason:f.get("reason")});}}>
          {[['frontPass','Front document legible'],['backPass','Back document legible'],['governmentPass','Government ID check passed'],['amlPass','AML review passed'],['ocrPass','Identity details match documents'],['screeningClear','Sanctions screening clear']].map(([name,label])=><label key={name}>{label}<select name={name} required defaultValue=""><option disabled value="">Choose result</option><option value="true">Pass / clear</option><option value="false">Fail / review required</option></select></label>)}
          <label>Compliance review reason<textarea name="reason" required maxLength={240}/></label>
          <button disabled={busy}>Record evidence review</button>
        </form>
      </section>}
      {["SUBMITTED", "VERIFICATION_PENDING", "COMPLIANCE_REVIEW"].includes(
        r.status,
      ) && (
        <form
          className="form-stack"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void submit("kyc/" + r.id + "/decision", {
              version: r.version,
              decision: f.get("decision"),
              reason: f.get("reason"),
              operatorToken: f.get("proof"),
            });
          }}
        >
          <label>
            {t("Decision", "القرار")}
            <select name="decision" required defaultValue="">
              <option disabled value="">
                {t("Choose a decision", "اختر القرار")}
              </option>
              <option disabled={!canApprove} value="APPROVED">
                {t("Approve", "اعتماد")}
              </option>
              <option value="CHANGES_REQUIRED">
                {t("Request correction", "طلب تصحيح")}
              </option>
              <option value="REJECTED">{t("Reject", "رفض")}</option>
            </select>
          </label>
          <label>
            {t("Decision reason", "سبب القرار")}
            <textarea required name="reason" maxLength={240} />
          </label>
          <OperatorField role="compliance" />
          {error && <p role="alert">{error}</p>}
          <button className="primary" disabled={busy}>
            {t("Record decision", "تسجيل القرار")}
          </button>
        </form>
      )}
    </Modal>
  );
}

type Allocation = {
  id: string;
  kind: string;
  amountMinor: string;
  status: string;
  version: number;
  topupId: string | null;
  journalId: string | null;
};
type History = {
  allocations: Allocation[];
  reservations: {
    id: string;
    transferId: string;
    amountMinor: string;
    finalJournalId: string | null;
  }[];
};
function WalletActivity({
  id,
  active,
  startWithTopUp,
  treasuryMinor,
  close,
  busy,
  error,
  submit,
}: {
  id: string;
  active: boolean;
  startWithTopUp: boolean;
  treasuryMinor?: string | null;
} & CommandProps) {
  const { t } = useLanguage(),
    [history, setHistory] = useState<History | null>(null),
    [failed, setFailed] = useState(false),
    [revision, refresh] = useState(0);
  const [action, setAction] = useState(startWithTopUp ? "ALLOCATE" : ""),
    [reference, setReference] = useState(() =>
      startWithTopUp ? crypto.randomUUID() : "",
    ),
    [review, setReview] = useState<Allocation | null>(null),
    [validation, setValidation] = useState("");
  useEffect(() => {
    const c = new AbortController();
    setFailed(false);
    adminRequest<History>(
      register + "wallets/" + id + "/activity",
      undefined,
      c.signal,
    )
      .then((h) => {
        if (!c.signal.aborted) setHistory(h);
      })
      .catch(() => {
        if (!c.signal.aborted) setFailed(true);
      });
    return () => c.abort();
  }, [id, revision]);
  const selectAction = (type: string, row?: Allocation) => {
    setAction(type);
    setReference(row?.id ?? crypto.randomUUID());
    setReview(row ?? null);
    setValidation("");
  };
  const labels: Record<string, string> = {
    ALLOCATE: t("Request top-up", "طلب شحن"),
    RECOVER: t("Recover unused capacity", "استرداد الرصيد غير المستخدم"),
    approve: review?.kind === "RECOVER"
      ? t("Approve and recover", "اعتماد واسترداد")
      : t("Approve allocation", "اعتماد التخصيص"),
    post: review?.kind === "RECOVER"
      ? t("Complete recovery", "استرداد التخصيص")
      : t("Post allocation", "ترحيل التخصيص"),
  };
  const create = action === "ALLOCATE" || action === "RECOVER";
  if (active && action)
    return (
      <form
        className="form-stack"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const minor = create ? fromDecimal(String(f.get("amount"))) : null;
          if (create && (!minor || BigInt(minor) > 999999999999n)) {
            setValidation(
              t(
                "Enter a positive AED amount with up to two decimals.",
                "أدخل مبلغاً موجباً بالدرهم.",
              ),
            );
            return;
          }
          setValidation("");
          void submit(
            "wallets/" + id + "/allocations/" + reference,
            {
              action,
              operatorToken: f.get("proof"),
              ...(create
                ? { amountMinor: minor }
                : { version: review?.version }),
            },
            true,
          );
        }}
      >
        <h3>{labels[action]}</h3>
        <small>
          <bdi>{reference}</bdi>
        </small>
        {review && (
          <DataList
            items={[
              [
                t("Movement", "الحركة"),
                review.kind === "ALLOCATE"
                  ? t("Top-up", "شحن")
                  : t("Recovery", "استرداد"),
              ],
              [t("Amount", "المبلغ"), money(review.amountMinor)],
            ]}
          />
        )}
        {(action === "ALLOCATE" || review?.kind === "ALLOCATE") && (
          <div className="notice">
            {t("Treasury available", "رصيد الخزينة المتاح")} ·{" "}
            <strong>{money(treasuryMinor)}</strong>
            <p>
              {t(
                "A top-up credits the wallet after independent approval and posting from funded treasury capacity.",
                "يُضاف الرصيد إلى المحفظة بعد الاعتماد المستقل والترحيل من رصيد الخزينة الممول.",
              )}
            </p>
          </div>
        )}
        {create && (
          <label>
            {t("Amount in AED", "المبلغ بالدرهم")}
            <input name="amount" required inputMode="decimal" />
          </label>
        )}
        <OperatorField
          role={
            action === "approve"
              ? "checker"
              : action === "post"
                ? "maker / checker"
                : "maker"
          }
        />
        {(validation || error) && <p role="alert">{validation || error}</p>}
        <div className="actions">
          <button
            type="button"
            disabled={busy}
            onClick={() => (startWithTopUp ? close() : setAction(""))}
          >
            {t("Cancel", "إلغاء")}
          </button>
          <button className="primary" disabled={busy}>
            {labels[action]}
          </button>
        </div>
      </form>
    );
  if (failed)
    return (
      <p className="error" role="alert">
        {t("Wallet history unavailable.", "سجل المحفظة غير متاح.")}{" "}
        <button onClick={() => refresh((n) => n + 1)}>
          {t("Retry", "إعادة المحاولة")}
        </button>
      </p>
    );
  if (!history)
    return (
      <p role="status">
        {<NpayLoader compact label={t("Loading wallet activity…", "جارٍ تحميل نشاط المحفظة…")} />}
      </p>
    );
  return (
    <>
      {active && (
        <div className="actions">
          <button onClick={() => selectAction("RECOVER")}>
            {labels.RECOVER}
          </button>
          <button className="primary" onClick={() => selectAction("ALLOCATE")}>
            {t("Top up", "شحن")}
          </button>
        </div>
      )}
      <h3>{t("Latest allocations", "أحدث التخصيصات")}</h3>
      <Grid
        label="Allocation history"
        empty={t("No allocations recorded", "لا توجد تخصيصات مسجلة")}
        headers={[
          t("Reference", "المرجع"),
          t("Movement", "الحركة"),
          t("Amount", "المبلغ"),
          t("Status", "الحالة"),
          t("Journal / review", "القيد / المراجعة"),
        ]}
        rows={history.allocations.map((r) => ({
          key: r.id,
          cells: [
            r.id,
            r.kind === "ALLOCATE"
              ? t("Top-up", "شحن")
              : t("Recovery", "استرداد"),
            money(r.amountMinor),
            state(r.status),
            r.journalId ??
              (r.topupId ? (
                <a key="requests" href="#topups">
                  {t("Review top-up requests", "مراجعة طلبات الشحن")}
                </a>
              ) : active && ["REQUESTED", "APPROVED"].includes(r.status) ? (
                <button
                  key="review"
                  onClick={() =>
                    selectAction(
                      r.status === "REQUESTED" ? "approve" : "post",
                      r,
                    )
                  }
                >
                  {r.status === "REQUESTED"
                    ? r.kind === "RECOVER"
                      ? t("Approve and recover", "اعتماد واسترداد")
                      : labels.approve
                    : r.kind === "RECOVER"
                      ? t("Complete recovery", "استرداد التخصيص")
                      : labels.post}
                </button>
              ) : (
                "—"
              )),
          ],
        }))}
      />
      <h3>{t("Latest reservations", "أحدث الحجوزات")}</h3>
      <Grid
        label="Reservation history"
        empty={t("No reservations recorded", "لا توجد حجوزات مسجلة")}
        headers={[
          t("Transfer", "التحويل"),
          t("Amount", "المبلغ"),
          t("Final journal", "القيد النهائي"),
        ]}
        rows={history.reservations.map((r) => ({
          key: r.id,
          cells: [
            r.transferId,
            money(r.amountMinor),
            r.finalJournalId ?? t("Held", "محجوز"),
          ],
        }))}
      />
    </>
  );
}
