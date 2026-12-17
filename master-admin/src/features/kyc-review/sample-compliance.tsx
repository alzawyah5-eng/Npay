"use client";
import { useState } from "react";
import { Grid, Badge, Modal, DataList, Icon } from "../workspace/ui";
import { useLanguage, stamp } from "../workspace/language";
import { tone } from "../workspace/model";
import { audit } from "../workspace/sample";
import type { SampleProps } from "../treasury/sample-funding";
export function SampleCompliance({
  s,
  set,
  kyc,
}: { kyc: boolean } & SampleProps) {
  const { t, locale } = useLanguage(),
    [id, select] = useState(""),
    [documents, show] = useState(false),
    [reason, explain] = useState("");
  const c = s.customers.find((r) => r.id === id);
  function open(id: string) {
    select(id);
    show(false);
    explain("");
  }
  function decide(state: string) {
    if (
      !c ||
      c.state !== "Submitted" ||
      (state === "Approved" ? c.mismatch : !reason.trim())
    )
      return;
    set((prev) =>
      audit(
        {
          ...prev,
          customers: prev.customers.map((r) =>
            r.id === id ? { ...r, state } : r,
          ),
        },
        state + (reason.trim() ? " · " + reason.trim() : ""),
        id,
      ),
    );
    show(false);
  }
  return (
    <section className="card">
      <div className="cardhead">
        <h2>
          {kyc
            ? t("Identity review queue", "قائمة مراجعة الهوية")
            : t("Customer directory", "دليل العملاء")}
        </h2>
      </div>
      <Grid
        filter
        label="Customer records"
        empty={t("No customer records", "لا توجد سجلات")}
        headers={[
          t("Customer", "العميل"),
          t("Customer reference", "مرجع العميل"),
          t("Assigned agent", "الوكيل المسؤول"),
          t("KYC status", "حالة التحقق"),
          t("Submitted · Dubai", "أُرسل · دبي"),
        ]}
        rows={s.customers.map((r) => ({
          key: r.id,
          match: r.id + " " + r.name,
          status: r.state,
          time: r.at,
          open: () => open(r.id),
          cells: [
            r.name,
            r.id,
            s.agents.find((a) => a.id === r.agent)?.name,
            <Badge key="s" tone={tone(r.state)}>
              {r.state}
            </Badge>,
            stamp(r.at, locale),
          ],
        }))}
      />
      {c && (
        <Modal title={c.name} close={() => open("")}>
          <Badge tone={tone(c.state)}>{c.state}</Badge>
          <DataList
            items={[
              [t("Customer reference", "مرجع العميل"), c.id],
              [t("ID reference", "مرجع الهوية"), "•••• 0000"],
              [t("Revision", "المراجعة"), "1"],
              [
                t("Identity screening", "فحص الهوية"),
                t("Synthetic fixture", "عينة تجريبية"),
              ],
            ]}
          />
          <h3>{t("Field comparison", "مقارنة الحقول")}</h3>
          <Grid
            label="Evidence comparison"
            empty="—"
            headers={[
              t("Field", "الحقل"),
              t("Entered", "المدخل"),
              t("Extracted", "المستخرج"),
            ]}
            rows={[
              {
                key: "name",
                cells: [
                  t("Name", "الاسم"),
                  c.name,
                  c.mismatch ? t("Name mismatch", "الاسم غير مطابق") : c.name,
                ],
              },
            ]}
          />
          {c.mismatch && (
            <p className="notice">
              {t(
                "Name mismatch requires a corrected submission.",
                "يتطلب اختلاف الاسم تقديم تصحيح.",
              )}
            </p>
          )}
          {documents ? (
            <div className="doc-pair">
              {[
                t("ID front", "الوجه الأمامي"),
                t("ID back", "الوجه الخلفي"),
              ].map((side, index) => (
                <div key={side}>
                  <Icon name={index === 0 ? "frontId" : "backId"} size={32} />
                  <strong>{side}</strong>
                  <small>{t("SYNTHETIC SPECIMEN", "عينة تجريبية")}</small>
                </div>
              ))}
            </div>
          ) : (
            <button
              onClick={() => {
                set((prev) => audit(prev, "Viewed synthetic ID evidence", id));
                show(true);
              }}
            >
              <Icon name="eye" />
              {t("View sample documents", "عرض مستندات العينة")}
            </button>
          )}
          {kyc && c.state === "Submitted" && (
            <>
              <label>
                {t("Decision reason", "سبب القرار")}
                <input
                  value={reason}
                  maxLength={220}
                  onChange={(e) => explain(e.target.value)}
                />
              </label>
              <div className="actions">
                <button
                  onClick={() => decide("Rejected")}
                  disabled={!reason.trim()}
                >
                  {t("Reject", "رفض")}
                </button>
                <button
                  onClick={() => decide("Changes required")}
                  disabled={!reason.trim()}
                >
                  {t("Request correction", "طلب تصحيح")}
                </button>
                <button
                  className="primary"
                  disabled={c.mismatch || !documents}
                  onClick={() => decide("Approved")}
                >
                  {t("Approve identity", "الموافقة على الهوية")}
                </button>
              </div>
            </>
          )}
        </Modal>
      )}
    </section>
  );
}
