# 09 — State machines

## Agent
DRAFT → ONBOARDING_REVIEW → INVITED → ACTIVATION_PENDING → ACTIVE. REJECTED, SUSPENDED, CLOSED are controlled outcomes. ACTIVE requires approval, contact verification, MFA and valid authorization. Suspend blocks new commands, not historical reconciliation. Reactivation requires approval and current checks.

## KYC
DRAFT → SUBMITTED → VERIFICATION_PENDING → COMPLIANCE_REVIEW → APPROVED. Other outcomes: CHANGES_REQUIRED, REJECTED, EXPIRED, RESTRICTED. Approval applies only to the reviewed version; changed identity starts a new review. Government verification failure/missing evidence cannot be overridden by an agent.

## Allocation
REQUESTED → APPROVED → POSTED, or REJECTED/CANCELLED. Posted journal immutable; unused funds may be recovered via new request and approval. Concurrent reservation wins only with atomic capacity checks.

## Transfer
DRAFT → QUOTED → CUSTOMER_CONFIRMED → PAYMENT_VERIFIED → RESERVED → SUBMITTING → PROVIDER_PENDING → COMPLETED. Risk hold can interrupt before submit. EXPIRED/CANCELLED before execution releases only a safe reservation. A transport timeout or unrecognized result yields OUTCOME_UNKNOWN; query existing provider request and keep reserve. DEFINITELY_FAILED requires authoritative no-debit/no-payout evidence, otherwise reconcile. RETURN_PENDING → RETURNED and REFUND_PENDING → REFUNDED are separate from initial failure, each with evidence and compensating journals. COMPLETED requires confirmed provider payout, not HTTP acceptance. Do not allow client or staff to force success. Each transition records evidence, actor, version and correlation ID; out-of-order provider events must be resolved without financial duplication.

## Agent top-up request
REQUESTED -> IN_REVIEW -> APPROVED -> POSTED. REJECTED, CANCELLED and POST_FAILED are alternate outcomes. APPROVED is not a credit. POSTED requires exactly one balanced allocation journal, approved intent and live backing/agent checks. Retry only the same posting intent. Direct admin allocation uses the same funding and approval controls.
