-- One real Checker may create and approve the same allocation.
DO $single_checker_allocations$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT n.nspname AS schema_name,t.relname AS table_name,x.conname
    FROM pg_constraint x
    JOIN pg_class t ON t.oid=x.conrelid
    JOIN pg_namespace n ON n.oid=t.relnamespace
    WHERE n.nspname='npay'
      AND pg_get_constraintdef(x.oid) LIKE '%maker%'
      AND pg_get_constraintdef(x.oid) LIKE '%checker%'
  LOOP
    EXECUTE format('ALTER TABLE %I.%I DROP CONSTRAINT %I',
      c.schema_name,c.table_name,c.conname);
  END LOOP;
END
$single_checker_allocations$;
