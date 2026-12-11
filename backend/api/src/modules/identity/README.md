# Identity

Customer phone ownership is verified through Twilio SMS. The API stores only keyed digests of the phone challenge and one-time code, limits resends and attempts, expires codes after five minutes, and never returns a code to the app. Emirates ID checks are recorded as manual compliance evidence; no government verification integration is configured.

Configure the Twilio account SID, auth token and sender number in the backend environment. The API returns a service-unavailable response when these values are missing.