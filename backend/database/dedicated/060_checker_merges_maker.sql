-- Merge the maker role into checker: existing principals become checkers,
-- and checker members may prepare and approve separate actions. Existing
-- record-level checks still require two different principals for approval.
ALTER TABLE npay.principals
  DROP CONSTRAINT principals_role_check;

UPDATE npay.principals SET role='checker',version=version+1 WHERE role='maker';

ALTER TABLE npay.principals
  ADD CONSTRAINT principals_role_check
  CHECK(role IN ('master','checker','compliance','agent','worker','reconciler','auditor'));

ALTER TABLE npay_private.local_operator_keys
  DROP CONSTRAINT local_operator_keys_enrolled_role_check;

UPDATE npay_private.local_operator_keys
  SET enrolled_role='checker',operator_name=CASE WHEN operator_name='Treasury maker' THEN 'Checker' ELSE operator_name END
  WHERE enrolled_role='maker';

ALTER TABLE npay_private.local_operator_keys
  DROP CONSTRAINT IF EXISTS local_operator_keys_enrolled_role_check;
ALTER TABLE npay_private.local_operator_keys
  ADD CONSTRAINT local_operator_keys_enrolled_role_check
  CHECK(enrolled_role IN ('agent','checker','compliance'));

DO $normalize$
DECLARE f record;
  definition text;
BEGIN
  FOR f IN
    SELECT p.oid
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname IN ('npay','npay_private','npay_meta')
  LOOP
    definition:=pg_get_functiondef(f.oid);
    definition:=replace(definition, 'ARRAY[''maker'',''checker'']', 'ARRAY[''checker'']');
    definition:=replace(definition, 'ARRAY[''maker'']', 'ARRAY[''checker'']');
    definition:=replace(definition, 'role=''maker''', 'role=''checker''');
    definition:=replace(definition, 'role IN (''maker'',''checker'')', 'role=''checker''');
    definition:=replace(definition, 'p.role IN (''maker'',''checker'')', 'p.role=''checker''');
    definition:=replace(definition, 'p.role NOT IN (''maker'',''checker'')', 'p.role!=''checker''');
    definition:=replace(definition, 'p.role IN (''master'',''maker'',''checker'',''compliance'',''agent'')',
      'p.role IN (''master'',''checker'',''compliance'',''agent'')');
    definition:=replace(definition, 'p.role IN (''master'',''maker'',''checker'',''agent'',''compliance'')',
      'p.role IN (''master'',''checker'',''agent'',''compliance'')');
    definition:=replace(definition, '''master'',''maker'',''checker'',''compliance'',''agent''',
      '''master'',''checker'',''compliance'',''agent''');
    definition:=replace(definition, '''master'',''maker'',''checker'',''agent'',''compliance''',
      '''master'',''checker'',''agent'',''compliance''');
    EXECUTE definition;
  END LOOP;
END
$normalize$;
