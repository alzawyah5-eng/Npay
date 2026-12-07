# 03 — Agent identity and customer KYC

## Agent access
Master creates pending agent business and individual operator records, records onboarding location and licence/contract references as applicable, verifies email/phone ownership, and issues a short-lived one-time activation invite. Do not send reusable passwords by email/WhatsApp. Agent chooses password through the approved identity provider and enables MFA. Store provider subject identifiers, not raw passwords, in application database. Temporary token stored only as hash, expires and is single use. No common admin/agent account. Separate staff/agent roles and audiences or realms. No customer account or login. Suspend/revoke sessions and validate current membership on sensitive requests. Require recent step-up MFA on financial approvals and credential changes.

## Customer registration and KYC
1. Agent searches a scoped customer identity or creates a new profile with consent; verify the customer-controlled phone using an approved method. Customer does not create app credentials. Use unique customer ID/UIN and privacy-safe deduplication (keyed identifier digest; restricted lookup).
2. Collect manual Emirates ID number, legal name, date of birth, nationality, issue/expiry date; collect verified phone, address, residence status, country of birth, occupation, expected activity and other compliance-required fields. Exact required fields follow licensed partner and provider rules.
3. Scan front AND back using the authenticated agent mobile app camera, quality checks for glare, crop, blur and completeness. Never let agents browse another customer's identity images. Direct upload using short-lived, single-object authorization and isolated storage.
4. OCR extracts available fields as unverified suggestions. Customer/agent compares against manual values. Missing/mismatched fields trigger review, not automatic overwrite. Record provenance.
5. Verify with an authorized UAE government-supported source (e.g. ICP validation gateway or UAE PASS, subject to access and approved method). Record source, reference, result, timestamp and identity binding. OCR/photos and format checks alone do not establish authenticity. Liveness/face matching only where approved and necessary.
6. Sanctions/PEP screening, risk assessment and EDD where required. Compliance reviewer approves/rejects/requests changes; agent cannot self-approve. Reverify expired or changed identity and suspend when risk requires.
7. Block all live payout until current approved KYC, screening, payment authorization and corridor/agent eligibility are present.

## Storage and privacy
Store front/back image objects in private encrypted storage, never public URLs or Git; database contains restricted object references, provenance, hashes and retention metadata. Encrypt sensitive fields; never log identity numbers, images, OTPs or raw screening data. Scan content, enforce size/type, strip unnecessary metadata. Access images only through time-limited audited authorization. Retention and deletion policy must reflect applicable law, legal holds and approved jurisdiction; no arbitrary automatic deletion. Use synthetic non-real documents for tests.
