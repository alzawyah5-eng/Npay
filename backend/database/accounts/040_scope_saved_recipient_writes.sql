ALTER POLICY saved_recipient_read ON npay_app.saved_delivery_recipients TO npay_accounts;
ALTER POLICY saved_recipient_insert ON npay_app.saved_delivery_recipients TO npay_accounts;

REVOKE INSERT ON npay_app.saved_delivery_recipients FROM npay_accounts;
GRANT INSERT (agent_id, customer_id, option_id, request_key, recipient_instruction)
 ON npay_app.saved_delivery_recipients TO npay_accounts;
