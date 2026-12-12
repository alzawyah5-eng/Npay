/**
 * Phone verification can be skipped only by an explicitly enabled local,
 * mocked workspace. This setting never marks the stored phone as verified.
 */
export function localUnverifiedPhoneTransferAllowed(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (env.NPAY_NONPROD_PHONE_TRANSFER_BYPASS !== "true") return false;

  const safe =
    env.NPAY_ENV === "local" &&
    env.NPAY_PROVIDER_MODE === "mock" &&
    env.NPAY_ID_VERIFICATION_MODE === "mock" &&
    env.NPAY_LIVE_PAYOUTS_ENABLED === "false" &&
    env.NPAY_AGENT_CASH_COLLECTION_ENABLED === "false" &&
    env.FINXPLOR_PRODUCTION_ENABLED !== "true" &&
    env.PHOTONPAY_ENV !== "production";
  if (!safe) {
    throw new Error(
      "Unverified-phone transfer bypass requires the isolated local mock environment with live payouts disabled.",
    );
  }
  return true;
}
