import Link from "next/link";
import { LegalPage } from "../../features/legal/legal-page";

export const metadata = { title: "Privacy policy | Npay Agent", description: "How Npay Agent handles identity, wallet and transfer data." };

export default function Privacy() {
  return <LegalPage title="Privacy policy">
    <p>Npay Agent lets authorized agents register customers, manage beneficiaries and initiate transfers on their behalf.</p>
    <h2>Information used by the app</h2>
    <p>Agent onboarding uses contact details, business information and identity documents. Customer registration uses contact details, Emirates ID information, front and back images, and consent. When you scan an ID, on-device text recognition suggests values for you to review before submission.</p>
    <h2>Who uses this information</h2>
    <p>Assigned agents and authorized reviewers use submitted information for onboarding, identity checks and support. Transfer and payment providers receive the information needed to process the selected service. Wallet entries, transfer instructions, receipts and access logs help Npay track payments, reconcile balances and investigate account activity.</p>
    <h2>Your records and choices</h2>
    <p>Contact the Npay administrator who onboarded you to ask about your records or request a correction. Customers can make a request through their onboarding agent. Financial, identity-review and audit records may need to be retained for applicable recordkeeping obligations or unresolved transactions. You can also <Link href="/delete-account">request deletion of your agent account and associated data</Link>.</p>
  </LegalPage>;
}
