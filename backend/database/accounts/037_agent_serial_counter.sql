-- Keep committed agent codes. A rolled-back onboarding must not consume a number.
LOCK TABLE npay_app.accounts IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE npay_app.agent_serial_counter (
  singleton boolean PRIMARY KEY CHECK (singleton),
  last_number bigint NOT NULL CHECK (last_number >= 0)
);
REVOKE ALL ON npay_app.agent_serial_counter FROM PUBLIC;
INSERT INTO npay_app.agent_serial_counter
  SELECT true, coalesce(max(substr(agent_code,4)::bigint),0) FROM npay_app.accounts WHERE role='agent';

CREATE OR REPLACE FUNCTION npay_app.assign_agent_code() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,pg_temp AS $$
DECLARE n text;
BEGIN
 IF TG_OP='UPDATE' THEN
   IF NEW.agent_code IS DISTINCT FROM OLD.agent_code THEN RAISE check_violation; END IF;
 ELSIF NEW.agent_code IS NOT NULL THEN RAISE check_violation;
 ELSIF NEW.role='agent' THEN
   UPDATE npay_app.agent_serial_counter SET last_number=last_number+1
     WHERE singleton RETURNING last_number::text INTO STRICT n;
   NEW.agent_code:='AG-'||lpad(n,greatest(6,length(n)),'0');
 END IF;
 RETURN NEW;
END $$;
DROP SEQUENCE npay_app.agent_code_seq;
