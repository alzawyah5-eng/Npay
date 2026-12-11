"use client";
import { useState, type Dispatch, type SetStateAction } from "react";
import { useLanguage, stamp } from "../workspace/language";
import { Badge, DataList, Grid, Icon, Metric, Modal } from "../workspace/ui";
import { amount, fromDecimal, tone } from "../workspace/model";
import {
  audit,
  decideFunding,
  operator,
  type Sample,
} from "../workspace/sample";
export type SampleProps = { s: Sample; set: Dispatch<SetStateAction<Sample>> };
export function SampleFunding({
  s,
  set,
  wallets,
}: { wallets: boolean } & SampleProps) {
  const { t, locale } = useLanguage();
  const [sourceAgent, bindAgent] = useState(""),
    [selection, select] = useState(""),
    [reason, setReason] = useState(""),
    [error, setError] = useState("");
  const row = s.requests.find((r) => r.id === selection),
    wallet = s.agents.find((a) => a.id === selection);
  const open = (id: string) => {
    select(id);
    setError("");
    setReason("");
  };
  function decide(action: "approve" | "reject" | "post") {
    if (!row) return;
    const result = decideFunding(s, row.id, action, reason);
    if (result === s) {
      setError(
        t(
          "Check reviewer independence, request state, agent status, reason and available capacity.",
          "تحقق من استقلال المراجع والحالة والسبب والرصيد.",
        ),
      );
      return;
    }
    set((prev) => decideFunding(prev, row.id, action, reason));
    setError("");
  }
  return (
    <>
      <div className="metrics three">
        <Metric
          label={t("Treasury available", "رصيد الخزينة المتاح")}
          value={amount(s.treasury)}
          note={t("Reconciled sample opening", "رصيد افتتاحي تجريبي مطابق")}
          icon="wallets"
        />
        <Metric
          label={t("Agent available", "رصيد الوكلاء المتاح")}
          value={amount(
            s.agents
              .reduce((sum, a) => sum + BigInt(a.available), 0n)
              .toString(),
          )}
          note={t("Allocated capacity", "القدرة المخصصة")}
          icon="agents"
        />
        <Metric
          label={t("Reserved capacity", "الرصيد المحجوز")}
          value={amount(
            s.agents
              .reduce((sum, a) => sum + BigInt(a.reserved), 0n)
              .toString(),
          )}
          note={t("Outstanding reservations", "الحجوزات القائمة")}
          icon="staff"
        />
      </div>
      <section className="card">
        <div className="cardhead">
          <h2>
            {wallets
              ? t("Agent balances", "أرصدة الوكلاء")
              : t("Funding requests", "طلبات التمويل")}
          </h2>
          <button className="primary" onClick={() => open("new")}>
            <Icon name="plus" />
            {t("Request allocation", "طلب تخصيص")}
          </button>
        </div>
        {wallets ? (
          <Grid
            filter
            label="Wallets"
            empty="—"
            headers={[
              t("Agent", "الوكيل"),
              t("Available", "متاح"),
              t("Reserved", "محجوز"),
              t("Status", "الحالة"),
            ]}
            rows={s.agents.map((a) => ({
              key: a.id,
              match: a.name + " " + a.id,
              status: a.state,
              open: () => open(a.id),
              cells: [
                a.name,
                amount(a.available),
                amount(a.reserved),
                <Badge key="s" tone={tone(a.state)}>
                  {a.state}
                </Badge>,
              ],
            }))}
          />
        ) : (
          <Grid
            filter
            label="Requests"
            empty={t("No requests", "لا توجد طلبات")}
            headers={[
              t("Request", "الطلب"),
              t("Agent", "الوكيل"),
              t("Amount", "المبلغ"),
              t("Status", "الحالة"),
              t("Submitted · Dubai", "أُرسل · دبي"),
            ]}
            rows={s.requests.map((r) => ({
              key: r.id,
              time: r.at,
              match: r.id + " " + s.agents.find((a) => a.id === r.agent)?.name,
              status: r.state,
              open: () => open(r.id),
              cells: [
                r.id,
                s.agents.find((a) => a.id === r.agent)?.name,
                amount(r.minor),
                <Badge key="s" tone={tone(r.state)}>
                  {r.state}
                </Badge>,
                stamp(r.at, locale),
              ],
            }))}
          />
        )}
      </section>
      {(selection === "new" || selection === "recover") && (
        <Modal
          title={
            selection === "recover"
              ? t("Recover unused funds", "استرداد الرصيد غير المستخدم")
              : t("Request allocation", "طلب تخصيص")
          }
          close={() => open("")}
        >
          <form
            className="form-stack"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget),
                minor = fromDecimal(String(f.get("amount"))),
                agent = String(f.get("agent")),
                why = String(f.get("reason")).trim();
              if (
                !minor ||
                !why ||
                !s.agents.some((a) => a.id === agent && a.state === "Active")
              ) {
                setError(
                  t(
                    "Enter a positive AED amount with up to two decimals and a reason.",
                    "أدخل مبلغاً موجباً مع سبب.",
                  ),
                );
                return;
              }
              const id = "TU-" + crypto.randomUUID().slice(0, 8),
                record = {
                  id,
                  agent,
                  minor,
                  recovery: selection === "recover",
                  reason: why,
                  state: "Requested",
                  maker: operator,
                  at: new Date().toISOString(),
                };
              set((prev) =>
                audit(
                  { ...prev, requests: [record, ...prev.requests] },
                  "Requested",
                  id,
                ),
              );
              open(id);
            }}
          >
            <label>
              {t("Agent", "الوكيل")}
              <select
                name="agent"
                defaultValue={selection === "recover" ? sourceAgent : undefined}
              >
                {s.agents
                  .filter((a) => a.state === "Active")
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              {t("Amount in AED", "المبلغ بالدرهم")}
              <input
                required
                name="amount"
                inputMode="decimal"
                placeholder="0.00"
              />
            </label>
            <label>
              {t("Reason", "السبب")}
              <textarea name="reason" maxLength={250} required />
            </label>
            {error && <p role="alert">{error}</p>}
            <button className="primary">
              {t("Submit request", "تقديم الطلب")}
            </button>
          </form>
        </Modal>
      )}
      {row && (
        <Modal
          title={t("Funding review", "مراجعة التمويل")}
          close={() => open("")}
        >
          <p className="record-id">{row.id}</p>
          <Badge tone={tone(row.state)}>{row.state}</Badge>
          <DataList
            items={[
              [
                t("Agent", "الوكيل"),
                s.agents.find((a) => a.id === row.agent)?.name,
              ],
              [t("Amount", "المبلغ"), amount(row.minor)],
              [
                t("Movement", "الحركة"),
                row.recovery
                  ? t("Recovery to treasury", "استرداد للخزينة")
                  : t("Allocation to agent", "تخصيص للوكيل"),
              ],
              [t("Requested by", "مقدم الطلب"), row.maker],
              [t("Reason", "السبب"), row.reason],
              [t("Source", "المصدر"), "DEMO-OPEN-01"],
              [
                t("Journal reference", "مرجع القيد"),
                row.state === "Posted" ? "JRN-" + row.id : "—",
              ],
            ]}
          />
          {row.state === "Requested" &&
            (row.maker === operator ? (
              <p className="notice">
                {t(
                  "A different reviewer must approve your request.",
                  "يجب أن يوافق مراجع آخر على طلبك.",
                )}
              </p>
            ) : (
              <>
                <label>
                  {t("Rejection reason", "سبب الرفض")}
                  <input
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </label>
                <div className="actions">
                  <button
                    disabled={!reason.trim()}
                    onClick={() => decide("reject")}
                  >
                    {t("Reject", "رفض")}
                  </button>
                  <button className="primary" onClick={() => decide("approve")}>
                    {t("Approve request", "الموافقة على الطلب")}
                  </button>
                </div>
              </>
            ))}
          {row.state === "Approved" && (
            <>
              <p className="notice">
                {t(
                  "Approval recorded. Posting moves the allocation into the agent wallet.",
                  "تمت الموافقة. يُضاف التخصيص إلى المحفظة عند الترحيل.",
                )}
              </p>
              <button className="primary" onClick={() => decide("post")}>
                {t("Post allocation", "ترحيل التخصيص")}
              </button>
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </Modal>
      )}
      {wallet && (
        <Modal title={wallet.name} close={() => open("")}>
          <button
            disabled={
              wallet.state !== "Active" || BigInt(wallet.available) <= 0n
            }
            onClick={() => {
              bindAgent(wallet.id);
              open("recover");
            }}
          >
            {t("Recover unused funds", "استرداد الرصيد غير المستخدم")}
          </button>
          <DataList
            items={[
              [t("Available", "متاح"), amount(wallet.available)],
              [t("Reserved", "محجوز"), amount(wallet.reserved)],
            ]}
          />
          <h3>{t("Posted allocations", "التخصيصات المرحلة")}</h3>
          <Grid
            label="Posted allocations"
            empty={t(
              "No posted allocations in this register",
              "لا توجد تخصيصات مرحلة في هذا السجل",
            )}
            headers={[t("Reference", "المرجع"), t("Amount", "المبلغ")]}
            rows={s.requests
              .filter((r) => r.agent === wallet.id && r.state === "Posted")
              .map((r) => ({ key: r.id, cells: [r.id, amount(r.minor)] }))}
          />
        </Modal>
      )}
    </>
  );
}
