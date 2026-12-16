ALTER TABLE npay_app.finxplor_sandbox_drafts
  ADD COLUMN service_fee_minor bigint NOT NULL DEFAULT 0 CHECK (service_fee_minor >= 0),
  DROP CONSTRAINT finxplor_sandbox_drafts_source_currency_check,
  ADD CHECK ((source_currency = 'USD' AND service_fee_minor = 0)
          OR (source_currency = 'AED' AND customer_id IS NOT NULL
              AND agent_rate_id IS NOT NULL AND instruction_digest IS NOT NULL));
