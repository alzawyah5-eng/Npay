-- The admin workspace uses the npay_accounts runtime role for authenticated
-- dashboard requests. These functions validate the organization and scoped
-- admin/compliance proof internally. Grant only the KYC operations the
-- workspace controller invokes; do not grant schema-wide function access.
GRANT EXECUTE ON FUNCTION
  npay_private.dashboard_customer_phone_verified(uuid,bytea,uuid),
  npay_private.dashboard_kyc_review_state(uuid,uuid[]),
  npay_private.dashboard_kyc_with_corrections(uuid,bytea,uuid,integer,text,text,jsonb),
  npay_private.dashboard_mobile_review_checklist(uuid,bytea,uuid,jsonb,text)
TO npay_accounts;
