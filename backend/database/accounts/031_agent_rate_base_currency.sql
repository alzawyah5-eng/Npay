DO $$ BEGIN
  IF current_database() <> 'npay_local' OR current_user <> 'npay_accounts' THEN
    RAISE EXCEPTION 'Unexpected Npay account database';
  END IF;
END $$;

-- Every publication before this migration was denominated in USD.
ALTER TABLE npay_app.agent_exchange_rates
  ADD COLUMN base_currency text NOT NULL DEFAULT 'USD',
  DROP CONSTRAINT agent_exchange_rates_currency_check,
  DROP CONSTRAINT agent_exchange_rates_currency_revision_key,
  ADD CHECK ((base_currency = 'USD' AND currency IN ('BDT','INR','PKR'))
          OR (base_currency = 'AED' AND currency IN ('BDT','INR','PKR','PHP')
              AND source IN ('MANUAL','WITHDRAWN'))),
  ADD UNIQUE (base_currency,currency,revision),
  ADD UNIQUE (id,base_currency,currency);

ALTER TABLE npay_app.finxplor_sandbox_drafts
  ADD FOREIGN KEY (agent_rate_id,source_currency,receive_currency)
  REFERENCES npay_app.agent_exchange_rates(id,base_currency,currency) ON DELETE RESTRICT;
