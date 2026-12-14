-- KYC review reasons, submitted document sides, and independent check results
-- are admin-only. Remove the agent-facing case-detail database function.
REVOKE ALL ON FUNCTION npay_private.mobile_case_detail(uuid,uuid) FROM npay_accounts, PUBLIC;
DROP FUNCTION npay_private.mobile_case_detail(uuid,uuid);
