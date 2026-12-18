-- Keep old instructions immutable for drafts that captured them.
ALTER TABLE npay_app.saved_delivery_recipients ADD COLUMN replaces_id uuid UNIQUE;
GRANT INSERT (replaces_id) ON npay_app.saved_delivery_recipients TO npay_accounts;
CREATE OR REPLACE VIEW npay_app.available_delivery_recipients WITH (security_invoker=true) AS
 SELECT r.* FROM (
   SELECT id,agent_id,customer_id,option_id,request_key,recipient_instruction,observed_at FROM npay_app.delivery_recipient_records
   UNION ALL
   SELECT id,agent_id,customer_id,option_id,request_key,recipient_instruction,observed_at FROM npay_app.saved_delivery_recipients
 ) r WHERE NOT EXISTS (SELECT FROM npay_app.saved_delivery_recipients newer
   WHERE newer.replaces_id=r.id AND newer.customer_id=r.customer_id AND newer.option_id=r.option_id);
ALTER POLICY saved_recipient_insert ON npay_app.saved_delivery_recipients WITH CHECK (
 agent_id::text=current_setting('npay.finxplor_actor',true) AND npay_app.delivery_recipient_visible(customer_id)
 AND (replaces_id IS NULL OR EXISTS (SELECT FROM npay_app.available_delivery_recipients prior
 WHERE prior.id=saved_delivery_recipients.replaces_id AND prior.customer_id=saved_delivery_recipients.customer_id
 AND prior.option_id=saved_delivery_recipients.option_id)));
