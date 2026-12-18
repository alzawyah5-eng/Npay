CREATE FUNCTION npay_app.admin_delivery_recipient_visible(customer_ uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SET search_path=pg_catalog,pg_temp AS $$
DECLARE admin_ uuid := nullif(current_setting('npay.directory_admin',true),'')::uuid;
BEGIN
  IF admin_ IS NULL THEN RETURN false; END IF;
  RETURN EXISTS(SELECT FROM npay_private.directory_codes(admin_,'customers',ARRAY[customer_]));
END $$;
REVOKE ALL ON FUNCTION npay_app.admin_delivery_recipient_visible(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION npay_app.admin_delivery_recipient_visible(uuid) TO npay_accounts;
CREATE POLICY admin_directory_read ON npay_app.saved_delivery_recipients FOR SELECT TO npay_accounts
 USING (npay_app.admin_delivery_recipient_visible(customer_id));
CREATE POLICY admin_directory_read ON npay_app.delivery_recipient_records FOR SELECT TO npay_accounts
 USING (npay_app.admin_delivery_recipient_visible(customer_id));
