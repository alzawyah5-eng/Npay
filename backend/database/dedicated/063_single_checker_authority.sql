-- The merged Checker role may prepare and approve its own tasks.
-- Compliance remains a separate role.
ALTER TABLE npay.policies DROP CONSTRAINT IF EXISTS policies_check;
ALTER TABLE npay.adjustments DROP CONSTRAINT IF EXISTS adjustments_check;
ALTER TABLE npay.settlements DROP CONSTRAINT IF EXISTS settlements_check;

DO $single_checker$
DECLARE f record;
  definition text;
BEGIN
  FOR f IN
    SELECT p.oid
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='npay_private'
  LOOP
    definition:=pg_get_functiondef(f.oid);
    definition:=replace(definition, 'a.maker_id=actor OR ', '');
    definition:=replace(definition, ' OR a.maker_id=actor', '');
    definition:=replace(definition, 'OR r.maker_id=actor', '');
    definition:=replace(definition, 'r.maker_id<>actor', 'true');
    definition:=replace(definition, 'r.checker_id<>r.maker_id', 'true');
    definition:=replace(definition, 'a.checker_id<>a.maker_id', 'true');
    definition:=replace(definition, 'independent approval required', 'checker approval required');
    EXECUTE definition;
  END LOOP;
END
$single_checker$;
