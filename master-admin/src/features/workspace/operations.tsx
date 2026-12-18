"use client";
import { NpayLoader } from "./npay-loader";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type RefObject,
} from "react";
import Image from "next/image";
import Link from "next/link";
import { adminRequest } from "../accounts/api";
import { Badge, DataList, Grid, Icon, Modal, type TableRow } from "./ui";
import { amount, fromDecimal, tone } from "./model";
import { stamp, useLanguage } from "./language";
import { FundingEvidence } from "./funding-evidence";
import { RequestReceipt } from "./request-receipt";

export type Section = "wallets" | "topups" | "customers" | "kyc";
function SavedDeliveryRecipients({customerId}:{customerId:string}) {
  const {t}=useLanguage();
  const [rows,setRows]=useState<{id:string;legalName:string;maskedReference:string}[]>();
  const [busy,setBusy]=useState(false);
  const [failed,setFailed]=useState(false);
  async function load(){
    setBusy(true);
    setFailed(false);
    try {
      const result=await adminRequest<{items:NonNullable<typeof rows>}>(
        "finxplor/drafts/customers/"+encodeURIComponent(customerId)+"/recipients");
      setRows(result.items);
    } catch {setFailed(true);} finally {setBusy(false);}
  }
  return <section>
    <button type="button" disabled={busy} onClick={load}>{t("View saved delivery beneficiaries","عرض مستفيدي التحويل المحفوظين")}</button>
    {failed && <p role="alert">{t("Could not load beneficiaries.","تعذر تحميل المستفيدين.")}</p>}
    {rows && (rows.length ? <ul>{rows.map(row=><li key={row.id}>{row.legalName} · {row.maskedReference}</li>)}</ul>
      : <p>{t("No saved delivery beneficiaries.","لا يوجد مستفيدون محفوظون.")}</p>)}
  </section>;
}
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
  customerCode?: string;
  agentCode?: string;
  agentName?: string;
  hasConsent: boolean;
  phoneVerified: boolean;
  displayName?: string;
  caseId: string | null;
  status: string | null;
};
type Case = {
  id: string;
  agent: string;
  uinSuffix: string;
  customerCode?: string;
  agentCode?: string;
  agentName?: string;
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
  requirementResults?: Record<string, "PASS" | "FAIL" | "REVIEW" | "CORRECTION_REQUIRED">;
  requirementHistory?: { id: string; requirement: string; result: string; reason: string; reviewedAt: string; actorId: string }[];
  checklistStatus?: string;
  correctionRequest?: { id: string; reason: string; sourceCaseId?: string; items: { type: "PROFILE_FIELD" | "DOCUMENT_SIDE"; key: string; reason?: string }[] } | null;
  correctionResponseCaseId?: string | null;
};
type Item = Wallet | RequestRow | Customer | Case;
export type Page = {
  organization: string;
  items: Item[];
  nextCursor: string | null;
  treasuryMinor?: string | null;
  mobileAgents?: { agentCode?: string; id: string; name: string; walletAgentId: string | null }[];
  branches?: { id: string; name: string }[];
  recoveryRequests?: RecoveryRow[];
};
type RecoveryRow = { id: string; kind: "RECOVER"; agent: string; amountMinor: string; status: string; version: number; createdAt: string; journalId: string | null; walletAgentId: string; availableActions: string[] };
type FundingAction = "prepare" | "approve" | "post" | "reject";
const requirements = [
  ["profile_name","Legal name","name"],["profile_phone","Mobile number","phone"],
  ["profile_emirates_id","Emirates ID number","emiratesId"],["profile_nationality","Nationality","nationality"],
  ["profile_residence","Country of residence","residence"],["profile_date_of_birth","Date of birth","dateOfBirth"],
  ["profile_issue_date","ID issue date","issueDate"],["profile_expiry_date","ID expiry date","expiryDate"],
  ["profile_address","Residential address","address"],["profile_occupation","Occupation (optional)","occupation"],
  ["front_document","Front ID image","front"],["back_document","Back ID image","back"],
  ["government_id","Government ID check",null],["aml_review","AML review",null],
  ["identity_match","Identity details match",null],["sanctions_screening","Sanctions screening",null],
  ["phone_verification","Phone verification (optional under current local policy)",null],["consent","Customer consent",null],
] as const;
const checklistRows = requirements.filter(([key])=>key!=="consent");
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
  const recoveryProof = useRef<HTMLInputElement>(null);
  function open(id: string | null, topUp = false, decision: FundingAction | null = null) {
    if (mutation.current) return;
    setStartWithTopUp(topUp);
    setFundingAction(decision);
    select(id);
    setProblem("");
    inform("");
  }
  async function submit(path: string, body: object, walletMovement = false, keepSelection = false, onSuccess?: () => void) {
    if (mutation.current) return;
    mutation.current = true;
    save(true);
    setProblem("");
    try {
      const result = await adminRequest<{ status?: string }>(
        register + path,
        body,
      );
      onSuccess?.();
      if (!keepSelection) select(null);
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
  async function approveKyc(caseId: string, evidence: object, decision: object): Promise<boolean> {
    if (mutation.current) return false;
    mutation.current = true;
    save(true);
    setProblem("");
    try {
      // Persist the reviewed checklist first. The database decision routine
      // independently validates its immutable review events and evidence.
      await adminRequest(register + "kyc/" + caseId + "/evidence", evidence);
      await adminRequest(register + "kyc/" + caseId + "/decision", decision);
      select(null);
      inform(t("Customer KYC approved.", "Customer KYC approved."));
      await read();
      return true;
    } catch (e) {
      setProblem((e as Error).message);
      // Evidence recording and the final decision are separate database
      // commands. Refresh after a failed decision so the reviewer sees any
      // checklist evidence that was durably saved before the rejection.
      await read();
      return false;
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
    wallets: t("All wallets", "جميع المحافظ"),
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
      const agentNames = new Map(agents.map((agent) => [agent.id, [agent.agentCode,agent.name].filter(Boolean).join(" · ")]));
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
        t("Customer ID", "رقم العميل"),
        ...(section==="customers"?[t("Customer name","اسم العميل")]:[]),
        t("Registering agent", "وكيل التسجيل"),
        t("KYC status", "حالة الهوية"),
        section === "kyc"
          ? t("ID expiry", "انتهاء الهوية")
          : t("Phone verified", "تم التحقق من الهاتف"),
      ];
      rows = (page.items as (Customer | Case)[]).map((r) => ({
        key: r.id,
        match: [r.uinSuffix,r.agent,r.id,r.customerCode,r.agentCode,r.agentName,"displayName" in r ? r.displayName : ""].join(" "),
        status: r.status ?? undefined,
        open: () => open(r.id),
        cells: [
          <span key="customer" className="icon-label">
            <Icon name="customer" />{r.customerCode} · {"•••• " + r.uinSuffix}
          </span>,
          ...(section==="customers"?["displayName" in r && r.displayName ? r.displayName : "—"]:[]),
          r.agentName ? [r.agentCode,r.agentName].filter(Boolean).join(" · ") : r.agent,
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
        <h2>{heading}</h2>
        <button disabled={loading || busy} onClick={() => read()}>
          <Icon name="refresh" />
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
                <OperatorField role="checker" inputRef={recoveryProof} />
                {problem && <p className="error" role="alert">{problem}</p>}
                <div className="actions">
                  <button onClick={() => open(null)}>{t("Cancel", "إلغاء")}</button>
                  <button className="primary" disabled={busy} onClick={(e) => {
                    e.preventDefault();
                    const r = page.recoveryRequests?.find((item) => item.id === selected);
                    const operatorToken = recoveryProof.current?.value.trim();
                    if (!operatorToken) {
                      setProblem(t("Enter the checker session before approving this recovery.", "أدخل جلسة المراجع قبل اعتماد هذا الاسترداد."));
                      recoveryProof.current?.focus();
                      return;
                    }
                    if (r) void submit(`wallets/${r.walletAgentId}/allocations/${r.id}`, { action: "approve", version: r.version, operatorToken }, true);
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
                [customer.customerCode,"•••• " + customer.uinSuffix].filter(Boolean).join(" · "),
              ],
              [t("Customer name","اسم العميل"), customer.displayName ?? "—"],
              [t("Assigned agent", "الوكيل"), customer.agentName ? [customer.agentCode,customer.agentName].filter(Boolean).join(" · ") : customer.agent],
              [
                t("Consent recorded", "الموافقة مسجلة"),
                yes(customer.hasConsent),
              ],
              [t("Phone verified", "الهاتف موثق"), yes(customer.phoneVerified)],
              [t("Latest case", "أحدث ملف"), customer.caseId],
              [t("Status", "الحالة"), customer.status],
            ]}
          />
          <SavedDeliveryRecipients key={customer.id} customerId={customer.id}/>
        </Modal>
      )}
      {section === "kyc" && kyc && (
        <CaseReview
          key={kyc.id}
          row={kyc}
          close={() => open(null)}
          openCase={(id)=>{open(id);void read();}}
          busy={busy}
          error={problem}
          submit={submit}
          approveKyc={approveKyc}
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
    keepSelection?: boolean,
    onSuccess?: () => void,
  ) => Promise<void>;
  approveKyc?: (caseId: string, evidence: object, decision: object) => Promise<boolean>;
};
function OperatorField({ role, inputRef }: { role: string; inputRef?: RefObject<HTMLInputElement | null> }) {
  const { t } = useLanguage();
  return (
    <label>
      {t("Ledger operator session", "جلسة مشغل السجل")} · {role}
      <input
        ref={inputRef}
        name="proof"
        type="password"
        autoComplete="off"
        required
        maxLength={512}
      />
      <Link prefetch={false} href="/operator-sign-in" target="_blank" rel="noreferrer">
        {role === "compliance"
          ? t("Sign in as a named compliance member", "تسجيل الدخول كعضو امتثال")
          : t("Sign in as a named ledger member", "تسجيل الدخول كعضو في السجل المالي")}
      </Link>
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
  openCase,
  busy,
  error,
  submit,
  approveKyc,
}: CommandProps & { row: Case; openCase: (id: string) => void; approveKyc: NonNullable<CommandProps["approveKyc"]> }) {
  const { t, locale } = useLanguage(),
    today = new Date().toISOString().slice(0, 10);
  const [image, setImage] = useState<string | null>(null);
  const [profile, setProfile] = useState<Record<string,string> | null>(null);
  const [activeEvidenceTab, setActiveEvidenceTab] = useState<"identity" | "front" | "back">("identity");
  const [previewError, setPreviewError] = useState("");
  const [loadingSide, setLoadingSide] = useState(false);
  const [decision, setDecision] = useState("");
  const [corrections, setCorrections] = useState<Set<string>>(new Set());
  const [requirementResults, setRequirementResults] = useState<Record<string,string>>({});
  const [checklistSaveStatus, setChecklistSaveStatus] = useState("");
  const proofField = useRef<HTMLInputElement>(null);
  // AML and sanctions are explicit compliance checklist items. Consent remains
  // a recorded customer fact and phone verification is optional under local policy.
  useEffect(()=>{
    setRequirementResults(Object.fromEntries(requirements.map(([key])=>{
      if(key==="aml_review")return [key,r.requirementResults?.[key]??(r.checks.includes("AML")?"PASS":"REVIEW")];
      if(key==="sanctions_screening")return [key,r.requirementResults?.[key]??(r.screeningClear?"PASS":"REVIEW")];
      if(key==="consent")return [key,r.hasConsent?"PASS":"REVIEW"];
      return [key,r.requirementResults?.[key]==="PASS"?"PASS":"REVIEW"];
    })));
  },[r.id,r.requirementResults,r.requirementHistory,r.checks,r.screeningClear,r.hasConsent]);
  async function preview(side: "front" | "back") {
    setActiveEvidenceTab(side);
    setImage(null); setPreviewError(""); setLoadingSide(true);
    try {
      const result = await adminRequest<{image:string;mime:string}>("workspace/kyc/"+r.id+"/mobile-document", {side,operatorToken: proofField.current?.value});
      setImage("data:"+result.mime+";base64,"+result.image);
    } catch (e) {setPreviewError(e instanceof Error ? e.message : "Preview unavailable.");}
    finally {setLoadingSide(false);}
  }
  async function loadProfile() {
    setActiveEvidenceTab("identity");
    setPreviewError("");
    try { setProfile(await adminRequest<Record<string,string>>("workspace/kyc/"+r.id+"/mobile-profile", {operatorToken:proofField.current?.value})); }
    catch (e) { setPreviewError(e instanceof Error ? e.message : "Identity profile unavailable."); }
  }
  const reviewable = ["SUBMITTED","VERIFICATION_PENDING","COMPLIANCE_REVIEW"].includes(r.status);
  const currentResults={...r.requirementResults,...requirementResults};
  function saveRequirement(key:string,result:string) {
    const nextResults={...currentResults,[key]:result};
    setRequirementResults(nextResults);
    setChecklistSaveStatus("Saving checklist…");
    void submit("kyc/"+r.id+"/requirement",{
      operatorToken:proofField.current?.value,
      requirement:key,
      result,
      reason:`Compliance reviewer marked ${key} as ${result}.`,
      idempotencyKey:crypto.randomUUID(),
    },false,true,()=>setChecklistSaveStatus("Checklist saved"));
  }
  const pendingMandatory=requirements.filter(([key])=>!['profile_occupation','phone_verification'].includes(key)&&currentResults[key]!=="PASS");
  const approvalBlockers = [
    ...(pendingMandatory.length ? [`Complete required checklist: ${pendingMandatory.map(([key,label])=>`${label} (${currentResults[key]||"not reviewed"})`).join(", ")}`] : []),
    ...(r.disputedFields?.length ? ["Resolve identity field discrepancies"] : []),
    ...(!r.hasConsent ? ["Customer consent is missing"] : []),
    ...(!r.documents.includes("front") ? ["Front ID image has not passed review"] : []),
    ...(!r.documents.includes("back") ? ["Back ID image has not passed review"] : []),
    ...(!r.checks.includes("GOVERNMENT") ? ["Government ID check has not passed"] : []),
    ...(currentResults.aml_review!=="PASS" ? ["AML review has not passed"] : []),
    ...(!r.checks.includes("OCR_REVIEW") ? ["Identity-to-document check has not passed"] : []),
    ...(currentResults.sanctions_screening!=="PASS" ? ["Sanctions screening has not passed"] : []),
    ...(r.validUntil < today ? ["Identity document is expired or not yet valid"] : []),
  ];
  return (
    <Modal title={t("Identity review", "مراجعة الهوية")} close={close} className="kyc-review-dialog">
      <DataList
        items={[
          [t("Case reference", "مرجع الملف"), r.id],
          [t("Customer", "العميل"), [r.customerCode,"•••• " + r.uinSuffix].filter(Boolean).join(" · ")],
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
            currentResults.sanctions_screening==="PASS"
              ? t("Clear", "سليم")
              : t("Pending", "قيد المراجعة"),
          ],
        ]}
      />
      {!r.phoneVerified && (
        <p role="status">
          {t(
            "Phone OTP is temporarily not required to approve customer onboarding. Transfers remain locked until the agent verifies this customer’s registered number by SMS in the agent app.",
            "رمز الهاتف غير مطلوب مؤقتاً لاعتماد تسجيل العميل. يظل الرقم غير موثق، وتبقى التحويلات مقفلة حتى توثيقه.",
          )}
        </p>
      )}
      {r.status==="CHANGES_REQUIRED"&&<div className="notice form-stack" role="status">
        <strong>{t("This review is closed: corrections were requested.","This review is closed: corrections were requested.")}</strong>
        <p>{t("Do not approve this earlier case. The agent must submit a new KYC revision; approve that new case after reviewing its checklist.","Do not approve this earlier case. The agent must submit a new KYC revision; approve that new case after reviewing its checklist.")}</p>
        {r.correctionResponseCaseId?<button type="button" onClick={()=>openCase(r.correctionResponseCaseId!)}>{t("Open the agent's resubmission","Open the agent's resubmission")}</button>:<p>{t("Waiting for the agent to resubmit the requested fields or ID images.","Waiting for the agent to resubmit the requested fields or ID images.")}</p>}
      </div>}
      {reviewable && approvalBlockers.length > 0 && (
        <div role="status" className="form-stack">
          <strong>{t("Approval still needs", "متطلبات الاعتماد المتبقية")}</strong>
          <ul>{approvalBlockers.map((blocker) => <li key={blocker}>{t(blocker, blocker)}</li>)}</ul>
        </div>
      )}
      {r.mobileEvidence && <section className="form-stack kyc-evidence-section">
        <h3>{t("Customer identity & documents","Customer identity & documents")}</h3>
        {Boolean(r.disputedFields?.length) && <p role="status">{t("Identity fields requiring correction","حقول تختلف عن الهوية التجريبية")} · {r.disputedFields?.join(", ")}</p>}
        <OperatorField role="compliance" inputRef={proofField} />
        <div className="kyc-evidence-tabs" role="tablist" aria-label={t("Identity evidence views","Identity evidence views")}>
          <button type="button" role="tab" aria-selected={activeEvidenceTab==="identity"} className={activeEvidenceTab==="identity"?"active":""} onClick={()=>void loadProfile()}><Icon name="accountDetails" size={16} />{t("Identity details","Identity details")}</button>
          <button type="button" role="tab" aria-selected={activeEvidenceTab==="front"} className={activeEvidenceTab==="front"?"active":""} disabled={loadingSide} onClick={()=>void preview("front")}><Icon name="frontId" size={16} />{t("Front ID","Front ID")}</button>
          <button type="button" role="tab" aria-selected={activeEvidenceTab==="back"} className={activeEvidenceTab==="back"?"active":""} disabled={loadingSide} onClick={()=>void preview("back")}><Icon name="backId" size={16} />{t("Back ID","Back ID")}</button>
        </div>
        {loadingSide && <NpayLoader compact label={t("Opening document…", "جارٍ فتح المستند…")} />}
        {previewError && <p role="alert">{previewError}</p>}
        <div className="kyc-evidence-panel" role="tabpanel">
          {activeEvidenceTab==="identity" && (profile
            ? <DataList items={[["Legal name",profile.name],["Mobile",profile.phone],["Emirates ID",profile.emiratesId],["Nationality",profile.nationality],["Residence",profile.residence],["Date of birth",profile.dateOfBirth],["Issue date",profile.issueDate],["ID expiry",profile.expiryDate],["Address",profile.address],["Occupation",profile.occupation]]} />
            : <p>{t("Select Identity details to load the submitted customer profile.","Select Identity details to load the submitted customer profile.")}</p>)}
          {activeEvidenceTab!=="identity" && image && <Image unoptimized alt={activeEvidenceTab==="front"?t("Front of submitted identity document","Front of submitted identity document"):t("Back of submitted identity document","Back of submitted identity document")} src={image} width="960" height="600" style={{maxWidth:"100%",height:"auto",objectFit:"contain"}} />}
          {activeEvidenceTab!=="identity" && !image && !loadingSide && <p>{t("Select a side to open its submitted image.","Select a side to open its submitted image.")}</p>}
        </div>
        {r.correctionRequest && <div role="status" className="notice form-stack">
          <strong>{t("Correction requested from agent", "Correction requested from agent")}</strong>
          {r.correctionRequest.sourceCaseId && <p>{t("This is a resubmission for case:", "This is a resubmission for case:")} {r.correctionRequest.sourceCaseId}</p>}
          <p>{r.correctionRequest.reason}</p>
          {r.correctionRequest.items.length===0&&<p>{t("Legacy correction request: no individual items were recorded. The agent can review the full profile and replace ID images as needed; use the original decision note above during review.","Legacy correction request: no individual items were recorded. The agent can review the full profile and replace ID images as needed; use the original decision note above during review.")}</p>}
          <ul>{r.correctionRequest.items.map(i=><li key={i.type+":"+i.key}>{i.type==="DOCUMENT_SIDE" && <Icon name="rescan" size={16} />}{i.type==="DOCUMENT_SIDE"?`${i.key} ID image`:`Customer field: ${i.key}`}{i.reason?` — ${i.reason}`:""}</li>)}</ul>
          {r.correctionResponseCaseId && <p>{t("Agent resubmitted a new revision. New case:", "Agent resubmitted a new revision. New case:")} {r.correctionResponseCaseId}</p>}
        </div>}
        {reviewable?<div className="form-stack">
          <h3>{t("Requirement review", "Requirement review")}</h3>
          <p>{t("Select one checkbox in each row to record its review status.", "Select one checkbox in each row to record its review status.")}</p>
          {checklistSaveStatus && <small role="status">{checklistSaveStatus}</small>}
          <p>{t("Checklist status", "Checklist status")}: <strong>{(r.checklistStatus??"PENDING_REVIEW").replaceAll("_"," ")}</strong></p>
          <div className="kyc-requirement-table" role="table" aria-label={t("KYC requirement review checklist","KYC requirement review checklist")}>
            <div className="kyc-requirement-row kyc-requirement-header" role="row">
              <strong>{t("Requirement and submitted information","Requirement and submitted information")}</strong>
              <strong>{t("Approve","Approve")}</strong><strong>{t("Reject","Reject")}</strong>
              <strong>{t("Pending","Pending")}</strong><strong>{t("Correction","Correction")}</strong>
            </div>
            {checklistRows.map(([key,label,profileKey])=>{
              const value=profileKey&&profile?profile[profileKey]:null;
              const current=currentResults[key]??"";
              const history=(r.requirementHistory??[]).filter(entry=>entry.requirement===key);
              return <div className="kyc-requirement-row" role="row" key={key}>
                <div className="kyc-requirement-detail">
                  <strong>{label}</strong>
                  {profileKey&&!key.includes("document")&&profile&&<span>{value||t("Not provided","Not provided")}</span>}
                  {!profileKey&&["consent","phone_verification","sanctions_screening"].includes(key)&&<span>{key==="consent"?(r.hasConsent?t("Recorded","Recorded"):t("Missing","Missing")):key==="phone_verification"?(r.phoneVerified?t("Verified","Verified"):t("Not verified","Not verified")):(r.screeningClear?t("Clear","Clear"):t("Pending","Pending"))}</span>}
                  {history.length>0&&<details><summary>{t("Review history","Review history")} ({history.length})</summary><ul>{history.map(entry=><li key={entry.id}>{entry.result.replaceAll("_"," ")} · {entry.reason} · {stamp(entry.reviewedAt,locale)} · {entry.actorId}</li>)}</ul></details>}
                </div>
                {([["PASS","Approve"],["FAIL","Reject"],["REVIEW","Pending"],["CORRECTION_REQUIRED","Correction"]] as const).map(([result,resultLabel])=><label className="kyc-pass-check" key={result} aria-label={`${label}: ${resultLabel}`}>
                  <input type="checkbox" aria-label={`${resultLabel}: ${label}`} disabled={busy} checked={current===result} onChange={()=>saveRequirement(key,result)} />
                </label>)}
              </div>;
            })}
          </div>
          {(r.requirementHistory??[]).some(entry=>entry.requirement==="overall_decision")&&<details><summary>{t("Case decisions and status history","Case decisions and status history")}</summary><ul>{(r.requirementHistory??[]).filter(entry=>entry.requirement==="overall_decision").map(entry=><li key={entry.id}>{entry.result.replaceAll("_"," ")} · {entry.reason} · {stamp(entry.reviewedAt,locale)} · {entry.actorId}</li>)}</ul></details>}
        </div>:<p className="notice" role="status">{t("Checklist is read-only for this closed case. Review the agent's new submission to change KYC status.","Checklist is read-only for this closed case. Review the agent's new submission to change KYC status.")}</p>}
      </section>}
      {["SUBMITTED", "VERIFICATION_PENDING", "COMPLIANCE_REVIEW"].includes(
        r.status,
      ) && (
        <form
          className="form-stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (!proofField.current?.reportValidity()) return;
            const operatorToken = proofField.current.value;
            const decisionReason = decision === "APPROVED"
              ? "Compliance reviewer recorded approval after completing the checklist."
              : decision === "CHANGES_REQUIRED"
                ? "Compliance reviewer requested the selected customer corrections."
                : decision === "REJECTED"
                  ? "Compliance reviewer rejected the customer onboarding case."
                  : "Compliance reviewer kept the customer onboarding case under review.";
            const decisionBody = {
              version: r.version,
              decision,
              reason: decisionReason,
              operatorToken,
              corrections: [...corrections].map(value=>{const [type,key]=value.split(":");return {type,key,reason:`Compliance reviewer requested correction of ${key}.`};}),
            };
            if (decision === "APPROVED") {
              const evidenceResults = Object.fromEntries(requirements.map(([requirement]) => [
                requirement,
                { result: currentResults[requirement] ?? "REVIEW", reason: `Compliance checklist marked ${requirement} as ${currentResults[requirement] ?? "REVIEW"}.` },
              ]));
              void approveKyc(r.id, {
                operatorToken,
                results: evidenceResults,
                reason: "Compliance checklist submitted for final approval.",
                idempotencyKey: crypto.randomUUID(),
              }, decisionBody);
              return;
            }
            void submit("kyc/" + r.id + "/decision", decisionBody);
          }}
        >
          <label>
            {t("Decision", "القرار")}
            <select name="decision" required value={decision} onChange={e=>{setDecision(e.target.value);if(e.target.value!=="CHANGES_REQUIRED")setCorrections(new Set());}}>
              <option disabled value="">
                {t("Choose a decision", "اختر القرار")}
              </option>
              <option value="APPROVED">
                {t("Approve", "اعتماد")}
              </option>
              <option value="CHANGES_REQUIRED">
                {t("Request correction", "طلب تصحيح")}
              </option>
              <option value="COMPLIANCE_REVIEW">{t("Keep under review","Keep under review")}</option>
              <option value="REJECTED">{t("Reject", "رفض")}</option>
            </select>
          </label>
          {decision==="CHANGES_REQUIRED"&&<fieldset className="form-stack kyc-correction-section">
            <legend>{t("Select exactly what the agent must correct", "Select exactly what the agent must correct")}</legend>
            {[["name","Legal name"],["phone","Mobile number"],["emiratesId","Emirates ID number"],["nationality","Nationality"],["residence","Country of residence"],["dateOfBirth","Date of birth"],["issueDate","ID issue date"],["expiryDate","ID expiry date"],["address","Residential address"],["occupation","Occupation"]].map(([key,label])=>{const id="PROFILE_FIELD:"+key;return <label key={id}><input type="checkbox" checked={corrections.has(id)} onChange={e=>setCorrections(old=>{const next=new Set(old);if(e.target.checked)next.add(id);else next.delete(id);return next;})}/>{label}</label>;})}
            {[["front","Front of Emirates ID"],["back","Back of Emirates ID"]].map(([key,label])=>{const id="DOCUMENT_SIDE:"+key;return <label key={id}><input type="checkbox" checked={corrections.has(id)} onChange={e=>setCorrections(old=>{const next=new Set(old);if(e.target.checked)next.add(id);else next.delete(id);return next;})}/>{label}</label>;})}
            {!corrections.size&&<p className="error">{t("Select at least one field or image side.", "Select at least one field or image side.")}</p>}
          </fieldset>}
          {!r.mobileEvidence && <OperatorField role="compliance" inputRef={proofField} />}
          {error && <p role="alert">{error}</p>}
          <button className="primary" disabled={busy||(decision==="CHANGES_REQUIRED"&&!corrections.size)}>
            {t("Record decision", "Record decision")}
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
