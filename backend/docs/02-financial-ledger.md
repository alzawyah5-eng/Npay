# 02 — Treasury, agent wallet and ledger

## Three separate concepts
1. External funds: PhotonPay company account balance by actual currency, plus any approved bank/settlement accounts. Record source, as-of timestamp, pending commitments and evidence. The provider is authoritative for external balance.
2. Operational allocations: Npay-controlled, AED-denominated spending capacity only if backed by an approved funding/FX policy. Treasury available, agent available and agent reserved are distinct accounts. An allocation is not a provider transfer. No cross-currency backing is assumed.
3. Accounting/settlement: record actual customer receipts, obligations, provider debits, refunds, fees and commissions with finance-approved account mappings. Never treat allocated capacity as revenue or customer payment evidence. Before launch, finance/legal must approve the funding and accounting model, including ownership and safeguarding of customer money.

## Allocation example (synthetic, all AED)
Company approved capacity 50,000. Transfer allocation 10,000 to Agent A and 5,000 to Agent B. Treasury unallocated 35,000; agent available totals 15,000; external provider balance has not changed because of the internal allocation. Agent A requests a transfer with a quoted total capacity requirement of 500. Reserve 500: available 9,500, reserved 500. If provider completion is verified, consume the reserve and reconcile actual provider debit; if definitively rejected with no debit, release reserve. Unknown outcome holds reserve. Actual charges and settlement currency depend on confirmed contracts. No customer receipt or cash collection is implied by this example.

## Ledger invariants
- Append-only balanced journal entries, debit/credit per currency; an approved FX bridge with separate balanced legs is required for conversions. No floating point. Store integer minor units and currency scale; FX rate as exact decimal; round once per approved currency policy.
- Allocation and recovery require maker/checker, immutable approvals and source evidence; never set balances by editing fields. Recovery only from available, not reserved, balance.
- Each financial intent has a unique business idempotency key and payload hash. Same key with different payload fails. Journal postings have unique event references. Reversals reference original journals, never delete them.
- Lock relevant accounts in deterministic order within one database transaction; check spendability, backing and status at execution time. Prevent concurrent overspend. Balance projections must reconcile to the journal. Reconciliation breaks freeze affected new payouts.
- Treasury capacity cannot exceed conservatively verified backing after unsettled obligations, pending reservations, approved FX conversion and liquidity buffers; stale/missing evidence means no new allocation/payout. Do not deduct the same obligation twice. Company reserve and external provider balance require distinct displays.
- Authorize customer payment/receipt separately before committing payout. Agent commission is accrued under versioned policy only after provider-confirmed success; pay/settle separately, with reversal rules.

## Transaction mechanics
Immutable quote records source/target currency, exact send/receive amounts, fees, provider cost, expiry, provider quote reference (if supplied) and pricing policy version. Server calculates total wallet capacity requirement. Customer explicitly accepts exact quote and beneficiary. Atomic transaction inserts request, reservation and outbox event. Worker uses stable provider request reference. Never retry an ambiguous payout as a new order; query status and escalate until outcome known. Final success, definite failure, return and refund require evidence-driven journals and distinct states. Webhook replay, out-of-order events and timeouts must not duplicate movements or release uncertain funds.

## Reconciliation
Match internal transfer ID, provider order reference, provider account, debit currency/amount, fee, status and statement evidence. Compare external movements, internal journals and customer settlement obligations. Flag differences, freeze affected scope, resolve with approved adjustment journals. Cash collection/recovery and external prefunding rails are deliberately not specified until approved.

## Agent top-ups and administration
An agent top-up request is informational until treasury creates a funding intent, a different authorized checker approves it, and the ledger posts the allocation once. Treasury may also initiate allocations without a request. Validate agent active status, amount, currency, backing freshness and remaining unallocated capacity inside the posting transaction. Persist request/intent/journal relationships, reject reasons, actor and timestamps. Notify the agent after commit; refresh the wallet from the authoritative ledger projection, not a local increment. Failed or duplicate requests never mint capacity. Agent available, agent reserved, company unallocated and actual external PhotonPay balances must be separately labeled. Any actual external funding is separately verified and reconciled.
