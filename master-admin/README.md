# Npay master admin

Run `npm.cmd run dev:admin` from the Npay root and open http://localhost:3000. Start the API with `npm.cmd run dev:api` in a separate terminal.

The administrator signs in with email and password. Choose **Add agent** to open the four-step form. It collects the agent’s personal and business details, four required documents and a mobile sign-in password. The dashboard shows the enrolled agent’s name and email.

`src/app` contains the application shell and page. `src/features/accounts` handles authenticated API requests. `src/features/agents` contains the onboarding form. The Next.js rewrite forwards admin requests to the loopback NestJS API and keeps the session cookie on the same origin.
