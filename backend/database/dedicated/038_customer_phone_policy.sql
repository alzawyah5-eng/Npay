-- Provide a scoped, boolean-only phone check for the future mandatory-verification
-- policy. The API uses this only when NPAY_CUSTOMER_PHONE_VERIFICATION_REQUIRED=true.
CREATE FUNCTION npay_private.dashboard_customer_phone_verified(admin_ uuid,proof_ bytea,case_ uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE org uuid:=npay_private.dashboard_org(admin_); actor uuid; verified_ boolean;
BEGIN
  actor:=npay_private.dashboard_actor(org,proof_,ARRAY['compliance']);
  PERFORM npay_private.lock_org(org);
  SELECT c.phone_verified_at IS NOT NULL INTO verified_
    FROM npay.kyc_cases k JOIN npay.customers c
      ON (c.organization_id,c.agent_id,c.id)=(k.organization_id,k.agent_id,k.customer_id)
   WHERE k.organization_id=org AND k.id=case_;
  IF NOT FOUND THEN RAISE no_data_found; END IF;
  RETURN verified_;
END $$;
REVOKE ALL ON FUNCTION npay_private.dashboard_customer_phone_verified(uuid,bytea,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION npay_private.dashboard_customer_phone_verified(uuid,bytea,uuid) TO npay_api;
