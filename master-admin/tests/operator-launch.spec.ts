import { expect, test } from "@playwright/test";

const staging = process.env.NPAY_TEST_OPERATOR_ENV === "staging";
const issuer = staging ? "http://localhost:4111" : "http://localhost:4110";
const environment = staging ? "staging" : "local";
test.use({ baseURL: process.env.NPAY_TEST_DASHBOARD_URL || "http://localhost:3000" });

test("member sign-in recovers when its environment's service starts", async ({ page }) => {
  let ready = false;
  await page.route(issuer + "/ready", route => ready
    ? route.fulfill({ json: { environment } })
    : route.abort("connectionrefused"));
  await page.route(issuer + "/", route => route.fulfill({ body: "Passkey sign-in" }));
  await page.goto("/operator-sign-in");
  await expect(page.getByRole("button", { name: "Retry connection" })).toBeVisible();
  await expect(page.locator("pre")).toContainText(staging ? "staging/operator.mjs serve" : "auth:serve");
  ready = true;
  await page.getByRole("button", { name: "Retry connection" }).click();
  await expect(page).toHaveURL(issuer + "/");
});

test("member sign-in refuses a different environment on the expected port", async ({ page }) => {
  await page.route(issuer + "/ready", route => route.fulfill({ json: { environment: staging ? "local" : "staging" } }));
  await page.goto("/operator-sign-in");
  await expect(page.getByRole("status")).toContainText("another environment");
  await expect(page.locator('a[href^="http://localhost:411"]')).toHaveCount(0);
});
