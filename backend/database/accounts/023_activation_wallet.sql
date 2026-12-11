-- Existing references retain their original expiry and can still be redeemed or revoked.
CREATE FUNCTION npay_app.require_activation_wallet() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
DECLARE wallet jsonb;
BEGIN
  IF npay_private.dashboard_wallet_link(NEW.issued_by, NEW.account_id) IS NOT NULL THEN
    wallet := npay_private.mobile_workspace(NEW.account_id, 'home', NULL, NULL)->'wallet';
  END IF;
  IF (wallet->>'status') IS DISTINCT FROM 'ACTIVE'
     OR (wallet->'restricted') IS DISTINCT FROM 'false'::jsonb THEN
    RAISE EXCEPTION 'Activation requires an available agent wallet'
      USING ERRCODE = '23514', CONSTRAINT = 'agent_activation_wallet';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION npay_app.require_activation_wallet() FROM PUBLIC;
CREATE TRIGGER require_activation_wallet
  BEFORE INSERT OR UPDATE OF purpose, digest, account_id, issued_by ON npay_app.agent_access_codes
  FOR EACH ROW WHEN (NEW.purpose = 'activation')
  EXECUTE FUNCTION npay_app.require_activation_wallet();
