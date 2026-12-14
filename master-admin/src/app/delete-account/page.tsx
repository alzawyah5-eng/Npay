import { LegalPage } from "../../features/legal/legal-page";
import Link from "next/link";

export const metadata = { title: "Delete account | Npay Agent", description: "Request deletion of an Npay agent account and its associated data." };

export default function DeleteAccount() {
  const email = process.env.NPAY_PUBLIC_SUPPORT_EMAIL?.trim();
  const mailbox = email && /^[^\s@?&#]+@[^\s@?&#]+\.[^\s@?&#]+$/.test(email) ? email : "";
  const subject = encodeURIComponent("Request to delete my Npay Agent account");
  const body = encodeURIComponent("Please delete my Npay Agent account and associated personal data. Please confirm receipt and tell me how to verify my identity.");
  return <LegalPage title="Delete your agent account">
    <h2>Request deletion without the app</h2>
    <p>Contact the Npay administrator who issued your agent credentials using your onboarding contact details. Give your registered email and ask to delete your Npay Agent account and associated personal data. Keep passwords, verification codes and ID documents out of the message.</p>
    {mailbox && <p><Link href={`mailto:${mailbox}?subject=${subject}&body=${body}`}>Email {mailbox} to request deletion</Link></p>}
    <h2>Request deletion in the app</h2>
    <p>Open Profile → Delete account → Request account deletion. Submit the request to receive a reference you can use to follow up with your administrator.</p>
    <h2>What happens next</h2>
    <p>Your administrator verifies the request and reviews open transfers, wallet activity and any records that must be retained. Ask your administrator which records can be erased and how long any retained records must be kept. Submitting a request does not cancel an outstanding transfer.</p>
  </LegalPage>;
}
