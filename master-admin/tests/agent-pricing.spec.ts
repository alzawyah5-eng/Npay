import { expect, type Page } from "@playwright/test";
import { test } from "./admin-server";

test.setTimeout(180000);

async function openPricing(page: Page, origin: string) {
  await page.goto(origin + "/#pricing", { waitUntil: "domcontentloaded" });
  // Production assets and client authentication must finish before inspecting rows.
  await expect(
    page.getByRole("region", { name: "Exchange rates", exact: true }),
  ).toBeVisible({ timeout: 60000 });
}

test("administrator publishes manual and provider rates and withdraws a rate", async ({
  page,
  adminOrigin,
}) => {
  await page.clock.install();
  const expiresAt = new Date(Date.now() + 240000).toISOString();
  const provider = {
    id: "00000000-0000-4000-8000-000000000099",
    rate: "82.75",
    status: "CURRENT",
    usableUntil: expiresAt,
  };
  type Publication = {
    source: string;
    revision: number;
    rate: string | null;
    expiresAt: string | null;
    active: boolean;
  };
  let publication: Publication | null = null;
  let aedPublication: Publication | null = null;
  await page.route("**/v1/admin/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/me"))
      return route.fulfill({
        json: {
          name: "Fixture admin",
          role: "admin",
          id: "test",
          email: "test@example.invalid",
        },
      });
    if (path.endsWith("/pricing")) {
      if (route.request().method() === "GET")
        return route.fulfill({
          json: { pairs: [
            {baseCurrency: "USD", currency: "INR", provider, publication},
            {baseCurrency: "AED", currency: "INR", provider: null, publication: aedPublication},
          ] },
        });
      const body = route.request().postDataJSON();
      if (body.baseCurrency === "AED") {
        expect(body).toMatchObject({currency:"INR", source:"MANUAL", expectedRevision:0, rate:"23.45"});
        aedPublication = {source:"MANUAL", revision:1, active:true, rate:body.rate, expiresAt};
        return route.fulfill({json:aedPublication});
      }
      expect(body.baseCurrency).toBe("USD");
      expect(body.currency).toBe("INR");
      expect(body.expectedRevision).toBe(publication?.revision ?? 0);
      expect(body.requestId).toMatch(/^[a-f0-9-]{36}$/);
      if (body.source === "PROVIDER") {
        expect(body.observationId).toBe(provider.id);
        expect(body.rate).toBeUndefined();
      }
      if (body.source === "MANUAL") expect(body.rate).toBe("83.125");
      publication = {
        source: body.source,
        revision: body.expectedRevision + 1,
        active: body.source !== "WITHDRAWN",
        rate: body.source === "PROVIDER" ? provider.rate : (body.rate ?? null),
        expiresAt: body.source === "WITHDRAWN" ? null : expiresAt,
      };
      return route.fulfill({ json: publication });
    }
    if (path.endsWith("/monitoring"))
      return route.fulfill({
        json: {
          jobs: [
            {
              kind: "rate",
              subject: "USD/INR",
              outcome: "OBSERVED",
              code: "CURRENT",
              details: { exchangeRate: provider.rate, validUntil: expiresAt },
            },
          ],
          audit: [],
          transfers: [],
        },
      });
    if (path.endsWith("/agents"))
      return route.fulfill({ json: { agents: [] } });
    return route.fulfill({ json: { items: [], drafts: [] } });
  });
  await openPricing(page, adminOrigin);
  const rates = page.getByRole("region", {
    name: "Exchange rates",
    exact: true,
  });
  await expect(rates.getByRole("row")).toHaveCount(3);
  await expect(rates.getByRole("columnheader")).toHaveCount(8);
  await expect(rates.getByRole("columnheader")).toHaveText([
    "Currency pair",
    "Provider rate",
    "Provider expiry · Dubai",
    "Provider result",
    "Published source",
    "Published expiry · Dubai",
    "Published rate",
    "Actions",
  ]);
  await expect(
    page.getByRole("heading", {
      name: "Exchange rate observations",
      exact: true,
    }),
  ).toHaveCount(0);
  const row = page.getByRole("row").filter({ hasText: "USD/INR" });
  const aedRow = page.getByRole("row").filter({ hasText: "AED/INR" });
  await aedRow.getByRole("button", {name:"Manage rate"}).click();
  const aedDialog = page.getByRole("dialog");
  await expect(aedDialog.locator('option[value="PROVIDER"]')).toHaveCount(0);
  await aedDialog.getByLabel("Rate per 1 AED").fill("23.45");
  await aedDialog.getByRole("button", {name:"Publish to agents"}).click();
  await expect(aedRow.locator(".published-agent-rate strong")).toHaveText("23.45");
  await expect(row.getByRole("cell").nth(1)).toHaveText("82.75");
  await expect(row.getByText("Shown to agents", { exact: true })).toHaveCount(
    0,
  );
  await row.getByRole("button", { name: "Manage rate" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Rate per 1 USD").fill("83.125");
  await dialog.getByRole("button", { name: "Publish to agents" }).click();
  await expect(row).toContainText("83.125");
  await expect(row.locator(".published-agent-rate strong")).toHaveText(
    "83.125",
  );
  await expect(row.getByText("Shown to agents", { exact: true })).toBeVisible();
  await row.getByRole("button").click();
  await dialog.getByLabel("Price source").selectOption("PROVIDER");
  await dialog.getByRole("button", { name: "Publish to agents" }).click();
  await expect(row).toContainText("82.75");
  await expect(row.locator(".published-agent-rate strong")).toHaveText("82.75");
  await expect(row.getByRole("cell").nth(4)).toHaveText("Finxplor");
  await row.getByRole("button").click();
  await dialog.getByLabel("Price source").selectOption("WITHDRAWN");
  await dialog.getByRole("button", { name: "Withdraw rate" }).click();
  await expect(row).toContainText("Unpublished");
  await expect(row.locator(".published-agent-rate")).toHaveCount(0);
  await expect(row.getByRole("cell").nth(1)).toHaveText("82.75");
  await row.getByRole("button").click();
  await dialog.getByLabel("Rate per 1 USD").fill("83.125");
  await dialog.getByRole("button", { name: "Publish to agents" }).click();
  await expect(row.locator(".published-agent-rate strong")).toHaveText(
    "83.125",
  );
  await page.clock.fastForward(240001);
  await expect(row.getByRole("cell").nth(6)).toHaveText("Unpublished");
  await expect(row.locator(".published-agent-rate")).toHaveCount(0);
});

test("exchange rates join by currency pair, preserve missing sides and identify retained provider observations", async ({
  page,
  adminOrigin,
}, testInfo) => {
  const expiresAt = "2035-12-09T11:14:00Z";
  const publication = {
    source: "MANUAL",
    revision: 1,
    rate: "122",
    expiresAt,
    active: true,
  };
  await page.route("**/v1/admin/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/me"))
      return route.fulfill({
        json: {
          name: "Fixture admin",
          role: "admin",
          id: "test",
          email: "test@example.invalid",
        },
      });
    if (path.endsWith("/pricing"))
      return route.fulfill({
        json: {
          pairs: [
            {
              currency: "PKR",
              publication: {
                ...publication,
                rate: "280",
                expiresAt: "2020-01-01T00:00:00Z",
              },
              provider: null,
            },
            {
              currency: "BDT",
              publication,
              provider: {
                rate: "119.5",
                status: "RATE_EXPIRY_UNKNOWN",
                id: null,
                usableUntil: null,
              },
            },
            { currency: "INR", publication: null, provider: null },
          ],
        },
      });
    if (path.endsWith("/monitoring"))
      return route.fulfill({
        json: {
          jobs: [
            {
              kind: "rate",
              subject: "USD/INR",
              outcome: "OBSERVED",
              code: "RATE_EXPIRED",
              details: {
                exchangeRate: "83.6242",
                validUntil: "2026-07-28T02:37:00Z",
              },
            },
            {
              kind: "rate",
              subject: "USD/NPR",
              outcome: "OBSERVED",
              code: "RATE_EXPIRY_UNKNOWN",
              details: { exchangeRate: "134.25", validUntil: null },
            },
            {
              kind: "rate",
              subject: "USD/BDT",
              outcome: "ERROR",
              code: "INQUIRY_FAILED",
              details: {},
              last_success_details: { exchangeRate: "119.5", validUntil: null },
            },
          ],
          audit: [],
          transfers: [],
        },
      });
    if (path.endsWith("/agents"))
      return route.fulfill({ json: { agents: [] } });
    return route.fulfill({ json: { items: [], drafts: [] } });
  });
  await openPricing(page, adminOrigin);
  const rates = page.getByRole("region", {
    name: "Exchange rates",
    exact: true,
  });
  await expect(rates.getByRole("row")).toHaveCount(5);
  const row = (pair: string) =>
    rates.getByRole("row").filter({ hasText: pair });
  await expect(row("USD/BDT").getByRole("cell")).toHaveText([
    "USD/BDT",
    "119.5Last successful observation",
    "—",
    "INQUIRY_FAILED",
    "Manual",
    "09 Dec, 15:14",
    "122Shown to agents",
    "Manage rate",
  ]);
  await expect(row("USD/INR").getByRole("cell")).toHaveText([
    "USD/INR",
    "83.6242",
    "28 Jul, 06:37",
    "RATE_EXPIRED",
    "—",
    "—",
    "Unpublished",
    "Manage rate",
  ]);
  await expect(row("USD/NPR").getByRole("cell")).toHaveText([
    "USD/NPR",
    "134.25",
    "—",
    "RATE_EXPIRY_UNKNOWN",
    "—",
    "—",
    "—",
    "—",
  ]);
  await expect(row("USD/PKR").getByRole("cell").nth(6)).toHaveText(
    "Unpublished",
  );
  await expect(row("USD/PKR").getByRole("cell").nth(1)).toHaveText("—");
  await expect(rates.locator(".published-agent-rate")).toHaveCount(1);
  await expect(
    row("USD/BDT").getByRole("button", { name: "Manage rate" }),
  ).toBeInViewport({ ratio: 1 });
  await page.screenshot({
    path: testInfo.outputPath("exchange-rates-desktop.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  expect(
    await rates.evaluate(
      (element) => element.scrollWidth > element.clientWidth,
    ),
  ).toBe(true);
  await rates.evaluate((element) => {
    element.scrollLeft = element.scrollWidth;
  });
  await row("USD/BDT").getByRole("button", { name: "Manage rate" }).click();
  await expect(page.getByRole("dialog")).toHaveAccessibleName(
    "Manage agent rate · USD/BDT",
  );
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "العربية", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  const arabicRates = page.getByRole("region", {
    name: "أسعار الصرف",
    exact: true,
  });
  await expect(arabicRates.getByRole("columnheader")).toHaveText([
    "زوج العملة",
    "سعر المزود",
    "انتهاء سعر المزود · دبي",
    "نتيجة المزود",
    "مصدر السعر المنشور",
    "انتهاء السعر المنشور · دبي",
    "السعر المنشور",
    "الإجراءات",
  ]);
  await expect(
    arabicRates.getByText("معروض للوكلاء", { exact: true }),
  ).toHaveCount(1);
  await expect(
    arabicRates.getByRole("row").filter({ hasText: "USD/BDT" }),
  ).toContainText("آخر رصد ناجح");
  await expect(
    arabicRates
      .getByRole("row")
      .filter({ hasText: "USD/BDT" })
      .getByRole("button", { name: "إدارة السعر" }),
  ).toBeInViewport({ ratio: 1 });
  await page.screenshot({
    path: testInfo.outputPath("exchange-rates-arabic-mobile.png"),
    fullPage: true,
  });
});

for (const failedSource of ["pricing", "monitoring"] as const) {
  test(`rates remain visible when ${failedSource} fails and refresh reloads both sources`, async ({
    page,
    adminOrigin,
  }) => {
    let recovered = false;
    const reads = { pricing: 0, monitoring: 0 };
    await page.route("**/v1/admin/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/me"))
        return route.fulfill({
          json: {
            name: "Fixture admin",
            role: "admin",
            id: "test",
            email: "test@example.invalid",
          },
        });
      for (const source of ["pricing", "monitoring"] as const) {
        if (!path.endsWith("/" + source)) continue;
        reads[source]++;
        if (source === failedSource && !recovered)
          return route.fulfill({
            status: 503,
            json: { message: "Pricing unavailable" },
          });
        return route.fulfill({
          json:
            source === "pricing"
              ? {
                  pairs: [
                    {
                      currency: "BDT",
                      publication: {
                        source: "MANUAL",
                        revision: 1,
                        rate: recovered ? "123" : "122",
                        expiresAt: "2035-01-01T00:00:00Z",
                        active: true,
                      },
                      provider: null,
                    },
                  ],
                }
              : {
                  jobs: [
                    {
                      kind: "rate",
                      subject: "USD/BDT",
                      code: "RATE_EXPIRY_UNKNOWN",
                      outcome: "OBSERVED",
                      details: {
                        exchangeRate: recovered ? "120.25" : "119.5",
                        validUntil: null,
                      },
                    },
                  ],
                  audit: [],
                  transfers: [],
                },
        });
      }
      if (path.endsWith("/agents"))
        return route.fulfill({ json: { agents: [] } });
      return route.fulfill({ json: { items: [], drafts: [] } });
    });
    await openPricing(page, adminOrigin);
    const rates = page.getByRole("region", {
      name: "Exchange rates",
      exact: true,
    });
    await expect(rates.getByRole("row")).toHaveCount(2);
    const cells = rates
      .getByRole("row")
      .filter({ hasText: "USD/BDT" })
      .getByRole("cell");
    if (failedSource === "pricing") {
      await expect(cells.nth(6)).toHaveText("—");
      await expect(cells.nth(1)).toHaveText("119.5");
      await expect(
        page.getByRole("alert").filter({ hasText: "Pricing unavailable" }),
      ).toBeVisible();
    } else {
      await expect(cells.nth(6)).toHaveText("122Shown to agents");
      await expect(cells.nth(1)).toHaveText("—");
      await expect(
        page.getByText("Provider observations are unavailable.", {
          exact: false,
        }),
      ).toBeVisible();
    }
    const before = { ...reads };
    recovered = true;
    await page
      .getByRole("button", { name: "Refresh rates", exact: true })
      .click();
    await expect(cells.nth(6)).toHaveText("123Shown to agents");
    await expect(cells.nth(1)).toHaveText("120.25");
    await expect(
      cells.nth(7).getByRole("button", { name: "Manage rate" }),
    ).toBeEnabled();
    expect(reads.pricing).toBeGreaterThan(before.pricing);
    expect(reads.monitoring).toBeGreaterThan(before.monitoring);
    await expect(
      page.getByRole("button", { name: "Refresh rates", exact: true }),
    ).toBeEnabled();
  });
}
