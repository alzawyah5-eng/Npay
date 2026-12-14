import { LegalPage } from "../../features/legal/legal-page";

export const metadata = { title: "Terms and conditions | Npay Agent", description: "Terms for using the Npay agent workspace." };

export default function Terms() {
  return <LegalPage title="Terms and conditions">
    <p>Use Npay Agent only through the account assigned to you and within the permissions granted by your organization. Keep your password, verification codes and private access references confidential.</p>
    <h2>Serving a customer</h2>
    <p>Obtain the customer’s consent before submitting their details. Check scanned values against the original documents and confirm the beneficiary, delivery method and payment details with the customer.</p>
    <h2>Quotes and transfers</h2>
    <p>Rates marked as estimates can change. Review the current quote, fee, wallet debit and receiving amount before submitting a transfer. If the outcome is pending or uncertain, check the original transfer reference before taking further action.</p>
    <h2>Wallet and support</h2>
    <p>Your agent wallet shows the spending capacity allocated by your organization. Report discrepancies, unauthorized access and incorrect transfer details to your Npay administrator or through Profile → Contact support.</p>
  </LegalPage>;
}
