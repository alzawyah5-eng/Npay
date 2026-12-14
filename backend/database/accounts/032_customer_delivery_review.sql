ALTER TABLE npay_app.finxplor_sandbox_drafts
  ADD COLUMN recipient_instruction bytea,
  ADD COLUMN instruction_digest bytea,
  ADD CONSTRAINT customer_delivery_instruction CHECK (
    (recipient_instruction IS NULL AND instruction_digest IS NULL) OR
    (customer_id IS NOT NULL AND recipient_instruction IS NOT NULL AND instruction_digest IS NOT NULL
      AND octet_length(recipient_instruction) BETWEEN 29 AND 4096 AND octet_length(instruction_digest)=32)
  );
