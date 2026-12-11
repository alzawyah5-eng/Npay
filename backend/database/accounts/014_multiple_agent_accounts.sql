-- Keep one seeded administrator while allowing each agent a distinct login.
CREATE UNIQUE INDEX accounts_one_admin ON npay_app.accounts (role)
  WHERE role = 'admin';
ALTER TABLE npay_app.accounts DROP CONSTRAINT accounts_role_key;
CREATE INDEX accounts_agent_directory ON npay_app.accounts (created_at DESC, id DESC)
  WHERE role = 'agent';
