CREATE FUNCTION validate_aggregate() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE account text; value jsonb; projected numeric; negative_allowed boolean; old_count integer;
BEGIN
  IF NEW.revision<>OLD.revision+1 THEN RAISE EXCEPTION 'Revision must advance exactly once'; END IF;
  old_count:=jsonb_array_length(OLD.data->'journals');
  IF jsonb_array_length(NEW.data->'journals')<old_count THEN RAISE EXCEPTION 'Cannot remove journals'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(OLD.data->'journals') WITH ORDINALITY AS old_entry(item,idx) WHERE item IS DISTINCT FROM NEW.data->'journals'->((idx-1)::integer)) THEN RAISE EXCEPTION 'Cannot alter prior journals'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(OLD.data->'audit') WITH ORDINALITY AS old_entry(item,idx) WHERE item IS DISTINCT FROM NEW.data->'audit'->((idx-1)::integer)) THEN RAISE EXCEPTION 'Cannot alter prior audit'; END IF;
  FOR account,value IN SELECT * FROM jsonb_each(NEW.data->'balances') LOOP
    IF (value#>>'{}') !~ '^-?[0-9]+$' THEN RAISE EXCEPTION 'Noninteger balance'; END IF;
    SELECT COALESCE(sum((line->>'delta')::numeric),0) INTO projected FROM ledger_journals j CROSS JOIN LATERAL jsonb_array_elements(j.lines) line WHERE line->>'account'=account;
    IF projected<>(value#>>'{}')::numeric THEN RAISE EXCEPTION 'Projection must match append-only SQL journal'; END IF;
    negative_allowed:=account='backing' OR account LIKE '%:expense';
    IF NOT negative_allowed AND projected<0 THEN RAISE EXCEPTION 'Negative capacity'; END IF;
  END LOOP;
  IF (SELECT count(*) FROM ledger_journals)<>jsonb_array_length(NEW.data->'journals') THEN RAISE EXCEPTION 'SQL/state journal mismatch'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION validate_aggregate() FROM PUBLIC;
CREATE TRIGGER state_integrity BEFORE UPDATE ON npay_state FOR EACH ROW EXECUTE FUNCTION validate_aggregate();
