-- Keep encrypted storage details out of the public projection, including during rolling upgrades.
ALTER FUNCTION npay_private.mobile_beneficiaries(uuid,uuid) RENAME TO mobile_beneficiary_records;
CREATE FUNCTION npay_private.mobile_beneficiaries(account_ uuid, customer_ uuid) RETURNS jsonb
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT coalesce(jsonb_agg(item - 'walletCipher' ORDER BY position),'[]'::jsonb)
 FROM jsonb_array_elements(npay_private.mobile_beneficiary_records(account_,customer_))
 WITH ORDINALITY AS rows_(item,position)
$$;
REVOKE ALL ON FUNCTION npay_private.mobile_beneficiaries(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION npay_private.mobile_beneficiaries(uuid,uuid) TO npay_accounts;
