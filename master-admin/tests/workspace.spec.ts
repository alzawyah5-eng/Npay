import { expect } from "@playwright/test";
import { test } from "./admin-server";

test.beforeEach(async ({ page }) => {
  await page.route("**/v1/admin/me", (r) =>
    r.fulfill({ status: 401, json: { message: "Sign in again." } }),
  );
});
test("sample funding separates approval and posting and forbids self approval", async ({
  page,
  adminOrigin,
}) => {
  let mutations = 0;
  page.on("request", (r) => {
    if (r.method() === "POST") mutations++;
  });
  await page.goto(adminOrigin);
  await page.getByRole("button", { name: "Open sample workspace" }).click();
  await page.getByRole("link", { name: "Top-up requests" }).click();
  await page.getByRole("button", { name: "TU-0042" }).click();
  const modal = page.getByRole("dialog");
  await modal.getByRole("button", { name: "Approve request" }).click();
  await expect(modal.getByText("Approved", { exact: true })).toBeVisible();
  await expect(page.locator(".metric").first()).toContainText("42,000.00");
  await modal.getByRole("button", { name: "Post allocation" }).click();
  await expect(modal.getByText("Posted", { exact: true })).toBeVisible();
  await expect(
    modal.getByRole("button", { name: "Post allocation" }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.locator(".metric").first()).toContainText("39,500.00");
  await page.getByRole("button", { name: "Request allocation" }).click();
  await modal.getByLabel("Amount in AED").fill("100.53");
  await modal
    .getByLabel("Reason", { exact: true })
    .fill("Synthetic test allocation");
  await modal.getByRole("button", { name: "Submit request" }).click();
  await expect(modal).toContainText("A different reviewer");
  expect(mutations).toBe(0);
});
test("sample KYC, evidence audit, unknown outcome and scoped export", async ({
  page,
  adminOrigin,
}) => {
  await page.goto(adminOrigin);
  await page.getByRole("button", { name: "Open sample workspace" }).click();
  await page.getByRole("link", { name: "KYC review" }).click();
  await page.getByRole("button", { name: "Demo customer B" }).click();
  await page.getByRole("button", { name: "View sample documents" }).click();
  await expect(
    page.getByRole("button", { name: "Approve identity" }),
  ).toBeDisabled();
  await page.getByLabel("Decision reason").fill("Sample name mismatch");
  await page.getByRole("button", { name: "Request correction" }).click();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("cell", { name: "Changes required" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Staff & security" }).click();
  await expect(
    page.getByRole("cell", { name: "Viewed synthetic ID evidence" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Transfers", exact: true }).click();
  await page.getByLabel("Status filter").selectOption("Outcome unknown");
  await page.getByRole("button", { name: "TR-2026-8323" }).click();
  await expect(page.getByRole("dialog")).toContainText(
    "reservation is retained",
  );
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Reports" }).click();
  await page
    .getByLabel("Corridor", { exact: true })
    .selectOption({ label: "Philippines · GCash" });
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV" }).click();
  expect((await download).suggestedFilename()).toMatch(
    /sample-transfer-register\.csv$/,
  );
});
for (const width of [360, 768, 1024, 1440]) {
  test(
    "overview and navigation at " + width + "px",
    async ({ page, adminOrigin }, info) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(adminOrigin);
      await page.getByRole("button", { name: "Open sample workspace" }).click();
      await expect(
        page.getByRole("heading", { name: "Overview", exact: true }),
      ).toBeVisible();
      await expect(page.locator("section.activity").getByRole("img")).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      if (width === 1440 || width === 360)
        await page.screenshot({ path: info.outputPath("sample-overview.png") });
      if (width <= 768)
        await page.getByRole("button", { name: "Open navigation" }).click();
      await page.getByRole("link", { name: "Agents", exact: true }).click();
      await expect(
        page.getByRole("heading", { name: "Agent directory" }),
      ).toBeVisible();
    },
  );
}
test("Arabic navigation and funding approval work right to left", async ({
  page,
  adminOrigin,
}) => {
  await page.goto(adminOrigin);
  await page.getByRole("button", { name: "Open sample workspace" }).click();
  await page.getByRole("button", { name: "العربية" }).click();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await page.getByRole("link", { name: "طلبات الشحن" }).click();
  await page.getByRole("button", { name: "TU-0042" }).click();
  await page.getByRole("button", { name: "الموافقة على الطلب" }).click();
  await expect(
    page.getByRole("button", { name: "ترحيل التخصيص" }),
  ).toBeVisible();
});
test("expiration clears the connected record and returns to sign in", async ({
  page,
  adminOrigin,
}) => {
  await page.unroute("**/v1/admin/me");
  await page.route("**/v1/admin/me", (r) =>
    r.fulfill({
      json: {
        id: "s",
        role: "admin",
        name: "Synthetic reviewer",
        email: "synthetic@example.invalid",
      },
    }),
  );
  await page.route("**/v1/admin/agents", (r) =>
    r.fulfill({ json: { agents: [] } }),
  );
  await page.route("**/v1/admin/finxplor/drafts/monitoring", (r) =>
    r.fulfill({ status: 401, json: { message: "Sign in again." } }),
  );
  await page.goto(adminOrigin);
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "session expired",
  );
  await expect(
    page.getByRole("heading", { name: "Admin sign in" }),
  ).toBeVisible();
});

test("agent lifecycle, versioned policy and revocation use only sample records", async ({
  page,
  adminOrigin,
}) => {
  await page.goto(adminOrigin);
  await page.getByRole("button", { name: "Open sample workspace" }).click();
  await page.getByRole("link", { name: "Agents", exact: true }).click();
  await page.getByRole("button", { name: "Add sample agent" }).click();
  await page.getByLabel("Sample business name").fill("Fixture Exchange");
  await page.getByLabel("Location", { exact: true }).fill("Dubai");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Create sample agent" }).click();
  await page
    .getByLabel("Account change reason")
    .fill("Physical intake verified");
  await page.getByRole("button", { name: "Activate sample agent" }).click();
  await expect(
    page.getByRole("dialog").getByText("Active", { exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Pricing & routes" }).click();
  await page.getByRole("button", { name: "Edit sample policy" }).click();
  await page.getByRole("button", { name: "Approve and publish draft" }).click();
  await expect(page.getByRole("dialog")).toContainText("AED 6.00");
  await page.getByLabel("Proposed fee in AED").fill("7.25");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(
    page.getByRole("button", { name: "Approve and publish draft" }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Staff & security" }).click();
  await page.getByRole("button", { name: "Demo maker" }).click();
  await page.getByRole("button", { name: "Revoke sample session" }).click();
  await expect(
    page.getByRole("button", { name: "Revoke sample session" }),
  ).toBeDisabled();
});
