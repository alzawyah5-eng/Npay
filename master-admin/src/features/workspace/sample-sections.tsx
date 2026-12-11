"use client";
import { useState } from "react";
import { type Section, amount, fromDecimal, tone } from "./model";
import { audit, operator } from "./sample";
import { useLanguage, stamp } from "./language";
import { Badge, Grid, DataList, Modal, Icon } from "./ui";
import { SampleFunding, type SampleProps } from "../treasury/sample-funding";
import { SampleCompliance } from "../kyc-review/sample-compliance";
import { TransferTable } from "./overview";
import { Reports } from "../reports/register";
export function SampleSection({
  page,
  s,
  set,
}: { page: Section } & SampleProps) {
  const { t, locale } = useLanguage(),
    [id, select] = useState(""),
    [reason, explain] = useState(""),
    [error, fail] = useState("");
  const props = { s, set },
    agent = s.agents.find((a) => a.id === id);
  function open(id: string) {
    select(id);
    explain("");
    fail("");
  }
  const auditRows = s.events.map((e) => ({
    key: e.id,
    time: e.at,
    match: [e.what, e.actor, e.ref].join(" "),
    cells: [e.what, e.ref, e.actor, stamp(e.at, locale)],
  }));
  if (page === "wallets" || page === "topups")
    return <SampleFunding {...props} wallets={page === "wallets"} />;
  if (page === "customers" || page === "kyc")
    return <SampleCompliance {...props} kyc={page === "kyc"} />;
  if (page === "reports") return <Reports rows={s.transfers} sample />;
  if (page === "transfers")
    return (
      <section className="card">
        <div className="cardhead">
          <h2>{t("Transfer register", "سجل التحويلات")}</h2>
          <small>
            {s.transfers.length} {t("records", "سجلاً")}
          </small>
        </div>
        <TransferTable rows={s.transfers} />
      </section>
    );
  if (page === "agents")
    return (
      <section className="card">
        <div className="cardhead">
          <h2>{t("Agent directory", "دليل الوكلاء")}</h2>
          <button className="primary" onClick={() => open("new")}>
            <Icon name="plus" />
            {t("Add sample agent", "إضافة وكيل تجريبي")}
          </button>
        </div>
        <Grid
          filter
          label="Agents"
          empty={t("No agents", "لا يوجد وكلاء")}
          headers={[
            t("Agent", "الوكيل"),
            t("Agent ID", "معرف الوكيل"),
            t("Location", "الموقع"),
            t("Available capacity", "الرصيد المتاح"),
            t("Status", "الحالة"),
          ]}
          rows={s.agents.map((a) => ({
            key: a.id,
            match: [a.name, a.id, a.area].join(" "),
            status: a.state,
            open: () => open(a.id),
            cells: [
              a.name,
              a.id,
              a.area,
              amount(a.available),
              <Badge key="s" tone={tone(a.state)}>
                {a.state}
              </Badge>,
            ],
          }))}
        />
        {id === "new" && (
          <Modal
            title={t("Add sample agent", "إضافة وكيل تجريبي")}
            close={() => open("")}
          >
            <form
              className="form-stack"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget),
                  name = String(f.get("name")).trim(),
                  area = String(f.get("area")).trim();
                if (!name || !area) return;
                const id = "AG-" + crypto.randomUUID().slice(0, 8);
                set((prev) =>
                  audit(
                    {
                      ...prev,
                      agents: [
                        ...prev.agents,
                        {
                          id,
                          name,
                          area,
                          email:
                            "operator-" + id.toLowerCase() + "@example.invalid",
                          state: "Pending",
                          available: "0",
                          reserved: "0",
                        },
                      ],
                    },
                    "Agent onboarding recorded",
                    id,
                  ),
                );
                open(id);
              }}
            >
              <label>
                {t("Sample business name", "اسم الشركة التجريبية")}
                <input name="name" required maxLength={100} />
              </label>
              <label>
                {t("Location", "الموقع")}
                <input name="area" required maxLength={80} />
              </label>
              <label className="check">
                <input type="checkbox" required />
                {t(
                  "Physical onboarding recorded for this sample",
                  "تم تسجيل الحضور الشخصي لهذه العينة",
                )}
              </label>
              <button className="primary">
                {t("Create sample agent", "إنشاء وكيل تجريبي")}
              </button>
            </form>
          </Modal>
        )}
        {agent && (
          <Modal title={agent.name} close={() => open("")}>
            <Badge tone={tone(agent.state)}>{agent.state}</Badge>
            <DataList
              items={[
                [t("Agent ID", "معرف الوكيل"), agent.id],
                [t("Named operator", "المشغل"), agent.email],
                [t("Location", "الموقع"), agent.area],
                [
                  t("Wallet available", "الرصيد المتاح"),
                  amount(agent.available),
                ],
                [t("Reserved", "محجوز"), amount(agent.reserved)],
                [
                  t("Sample corridor policy", "سياسة المسارات التجريبية"),
                  "BDT / PHP",
                ],
              ]}
            />
            <label>
              {t("Account change reason", "سبب تغيير الحساب")}
              <input
                value={reason}
                onChange={(e) => explain(e.target.value)}
                maxLength={160}
              />
            </label>
            <div className="actions">
              <button
                disabled={!reason.trim()}
                onClick={() => {
                  const state =
                    agent.state === "Active" ? "Suspended" : "Active";
                  set((prev) =>
                    audit(
                      {
                        ...prev,
                        agents: prev.agents.map((a) =>
                          a.id === id ? { ...a, state } : a,
                        ),
                      },
                      state + " · " + reason.trim(),
                      id,
                    ),
                  );
                  explain("");
                }}
              >
                {agent.state === "Active"
                  ? t("Suspend sample agent", "تعليق الوكيل التجريبي")
                  : t("Activate sample agent", "تفعيل الوكيل التجريبي")}
              </button>
            </div>
            <h3>{t("Assigned transfers", "تحويلات الوكيل")}</h3>
            <Grid
              label="Assigned activity"
              empty={t("No assigned transfers", "لا توجد تحويلات مرتبطة")}
              headers={[t("Reference", "المرجع"), t("Status", "الحالة")]}
              rows={s.transfers
                .filter((r) => r.agent === id)
                .map((r) => ({ key: r.id, cells: [r.id, r.state] }))}
            />
          </Modal>
        )}
      </section>
    );
  if (page === "reconciliation")
    return (
      <section className="card">
        <div className="cardhead">
          <h2>{t("Unmatched items", "بنود غير مطابقة")}</h2>
          <Badge tone="amber">{t("1 open hold", "حجز واحد مفتوح")}</Badge>
        </div>
        <Grid
          filter
          label="Exceptions"
          empty="—"
          headers={[
            t("Case", "الحالة"),
            t("Transaction", "المعاملة"),
            t("Reserved", "محجوز"),
            t("Investigation", "التحقيق"),
          ]}
          rows={[
            {
              key: "RC-001",
              open: () => open("hold"),
              cells: [
                "RC-001",
                s.transfers[1].id,
                s.transfers[1].reserved,
                <Badge key="s" tone="amber">
                  {s.hold}
                </Badge>,
              ],
            },
          ]}
        />
        {id && (
          <Modal
            title={t("Reconciliation case", "حالة المطابقة")}
            close={() => open("")}
          >
            <DataList
              items={[
                [t("Transfer reference", "مرجع التحويل"), s.transfers[1].id],
                [
                  t("Expected reservation", "الحجز المتوقع"),
                  s.transfers[1].reserved,
                ],
                [
                  t("Provider evidence", "دليل المزود"),
                  t("Final outcome unavailable", "النتيجة النهائية غير متاحة"),
                ],
                [t("Reservation", "الحجز"), t("Retained", "تم الاحتفاظ به")],
              ]}
            />
            <form
              className="form-stack"
              onSubmit={(e) => {
                e.preventDefault();
                if (reason.trim())
                  set((prev) =>
                    audit(
                      { ...prev, hold: "Investigating" },
                      "Investigation note · " + reason.trim(),
                      "RC-001",
                    ),
                  );
                open("");
              }}
            >
              <label>
                {t("Investigation note", "ملاحظة التحقيق")}
                <textarea
                  required
                  maxLength={240}
                  value={reason}
                  onChange={(e) => explain(e.target.value)}
                />
              </label>
              <button className="primary" disabled={!reason.trim()}>
                {t("Record investigation", "تسجيل التحقيق")}
              </button>
            </form>
          </Modal>
        )}
      </section>
    );
  if (page === "pricing")
    return (
      <section className="card">
        <div className="cardhead">
          <h2>{t("Corridor policies", "سياسات المسارات")}</h2>
          <button onClick={() => open("policy")}>
            {t("Edit sample policy", "تعديل سياسة العينة")}
          </button>
        </div>
        <Grid
          label="Corridors"
          empty="—"
          headers={[
            t("Destination", "الوجهة"),
            t("Method", "الطريقة"),
            t("Service fee", "رسوم الخدمة"),
            t("Effective policy", "السياسة السارية"),
          ]}
          rows={["Bangladesh", "Philippines"].map((v, i) => ({
            key: v,
            cells: [
              v,
              i ? "GCash · PHP" : "bKash · BDT",
              amount(s.fee),
              "v" + s.version,
            ],
          }))}
        />
        {id && (
          <Modal
            title={t("Sample pricing policy", "سياسة تسعير تجريبية")}
            close={() => open("")}
          >
            <DataList
              items={[
                [t("Current fee", "الرسوم الحالية"), amount(s.fee)],
                [t("Current version", "الإصدار الحالي"), String(s.version)],
                [
                  t("Draft fee", "الرسوم المقترحة"),
                  s.policy === "Draft" ? amount(s.draftFee) : "—",
                ],
              ]}
            />
            <form
              className="form-stack"
              onSubmit={(e) => {
                e.preventDefault();
                const minor = fromDecimal(
                  String(new FormData(e.currentTarget).get("amount")),
                );
                if (!minor) {
                  fail(
                    t(
                      "Enter a valid positive fee.",
                      "أدخل رسوماً موجبة صحيحة.",
                    ),
                  );
                  return;
                }
                set((prev) =>
                  audit(
                    {
                      ...prev,
                      policy: "Draft",
                      policyMaker: operator,
                      draftFee: minor,
                    },
                    "Pricing draft saved",
                    "v" + (prev.version + 1),
                  ),
                );
                fail("");
              }}
            >
              <label>
                {t("Proposed fee in AED", "الرسوم المقترحة بالدرهم")}
                <input name="amount" inputMode="decimal" required />
              </label>
              <button>{t("Save draft", "حفظ المسودة")}</button>
            </form>
            {s.policy === "Draft" && s.policyMaker !== operator && (
              <button
                className="primary"
                onClick={() =>
                  set((prev) =>
                    prev.policy === "Draft" && prev.policyMaker !== operator
                      ? audit(
                          {
                            ...prev,
                            version: prev.version + 1,
                            fee: prev.draftFee,
                            policy: "Published",
                          },
                          "Published pricing policy",
                          "v" + (prev.version + 1),
                        )
                      : prev,
                  )
                }
              >
                {t("Approve and publish draft", "اعتماد ونشر المسودة")}
              </button>
            )}
            {s.policy === "Draft" && (
              <p className="notice">
                {t(
                  "Draft awaits independent policy approval. Accepted quotes retain their original terms.",
                  "تنتظر المسودة موافقة مستقلة. تحتفظ العروض المقبولة بشروطها الأصلية.",
                )}
              </p>
            )}
            {error && <p role="alert">{error}</p>}
          </Modal>
        )}
      </section>
    );
  if (page === "commissions")
    return (
      <section className="card">
        <div className="cardhead">
          <h2>{t("Commission register", "سجل العمولات")}</h2>
        </div>
        <Grid
          filter
          label="Commissions"
          empty="—"
          headers={[
            t("Accrual", "الاستحقاق"),
            t("Agent", "الوكيل"),
            t("Transfer", "التحويل"),
            t("Amount", "المبلغ"),
            t("Settlement", "التسوية"),
          ]}
          rows={[
            {
              key: "CM-001",
              open: () => open("CM-001"),
              status: s.commissions,
              cells: [
                "CM-001",
                s.agents[0].name,
                s.transfers[0].id,
                amount("100"),
                <Badge key="s" tone={tone(s.commissions)}>
                  {s.commissions}
                </Badge>,
              ],
            },
          ]}
        />
        {id && (
          <Modal
            title={t("Commission details", "تفاصيل العمولة")}
            close={() => open("")}
          >
            <DataList
              items={[
                [t("Accrual", "الاستحقاق"), id],
                [t("Qualifying transfer", "التحويل المؤهل"), s.transfers[0].id],
                [t("Policy version", "إصدار السياسة"), "v1"],
                [t("Accrued amount", "المبلغ المستحق"), amount("100")],
                [
                  t("Settlement evidence", "دليل التسوية"),
                  t("Awaiting evidence", "في انتظار الدليل"),
                ],
              ]}
            />
          </Modal>
        )}
      </section>
    );
  return (
    <>
      <section className="card">
        <div className="cardhead">
          <h2>{t("Staff access", "صلاحيات الموظفين")}</h2>
        </div>
        <Grid
          label="Staff"
          empty="—"
          headers={[
            t("Operator", "المشغل"),
            t("Role", "الدور"),
            t("Access", "الوصول"),
          ]}
          rows={[
            {
              key: "checker",
              cells: [
                operator,
                t("Reviewer", "مراجع"),
                t("Current sample session", "جلسة العينة الحالية"),
              ],
            },
            {
              key: "maker",
              open: () => open("maker"),
              cells: [
                "Demo maker",
                t("Treasury maker", "منشئ طلبات الخزينة"),
                s.makerSession
                  ? t("Active sample session", "جلسة تجريبية نشطة")
                  : t("Session revoked", "أُلغيت الجلسة"),
              ],
            },
          ]}
        />
      </section>
      {id === "maker" && (
        <Modal title="Demo maker" close={() => open("")}>
          <DataList
            items={[
              [t("Role", "الدور"), t("Treasury maker", "منشئ طلبات الخزينة")],
              [
                t("Session", "الجلسة"),
                s.makerSession ? t("Active", "نشطة") : t("Revoked", "ملغاة"),
              ],
            ]}
          />
          <button
            disabled={!s.makerSession}
            onClick={() =>
              set((prev) =>
                prev.makerSession
                  ? audit(
                      { ...prev, makerSession: false },
                      "Sample session revoked",
                      "Demo maker",
                    )
                  : prev,
              )
            }
          >
            {t("Revoke sample session", "إلغاء جلسة العينة")}
          </button>
        </Modal>
      )}
      <section className="card">
        <div className="cardhead">
          <h2>{t("Administrative audit", "التدقيق الإداري")}</h2>
        </div>
        <Grid
          filter
          label="Audit trail"
          empty="—"
          headers={[
            t("Action", "الإجراء"),
            t("Record", "السجل"),
            t("Operator", "المشغل"),
            t("Time · Dubai", "الوقت · دبي"),
          ]}
          rows={auditRows}
        />
      </section>
    </>
  );
}
