import { expect } from "@playwright/test";
import { test } from "./admin-server";

test("operation artwork follows the theme and selected navigation", async ({
  page,
  adminOrigin,
}) => {
  await page.route("**/v1/admin/**", (route) =>
    route.request().url().endsWith("/me")
      ? route.fulfill({ json: { id: "fixture", name: "Test Admin", role: "admin", email: "admin@example.invalid" } })
      : route.fulfill({ status: 503, json: { message: "Offline fixture" } }),
  );
  await page.goto(adminOrigin);
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  const overview = nav.getByRole("link", { name: "Overview" });
  const customers = nav.getByRole("link", { name: "Customers" });
  const home = overview.locator(".operation-icon");
  const people = customers.locator(".operation-icon");
  await expect(home).toHaveCSS("background-image", /dark_theme\/home\.webp/);
  await expect(people).toHaveCSS("background-image", /light_theme\/customers\.webp/);
  await customers.click();
  await expect(people).toHaveCSS("background-image", /dark_theme\/customers\.webp/);
  await expect(home).toHaveCSS("background-image", /light_theme\/home\.webp/);
  await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  await expect(home).toHaveCSS("background-image", /dark_theme\/home\.webp/);
  await page.goto(adminOrigin + "/privacy");
  const icons = page.locator("nav .operation-icon");
  await expect(icons).toHaveCount(3);
  for (const theme of ["light", "dark"]) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    const paths = await icons.evaluateAll(async (elements) =>
      Promise.all(elements.map(async (element) => {
        const image = new Image();
        image.src = getComputedStyle(element).backgroundImage.slice(5, -2);
        await image.decode();
        return new URL(image.src).pathname;
      })),
    );
    expect(paths).toEqual(
      ["privacy_policy", "terms_conditions", "delete_account"].map(
        (name) => "/branding/operations/" + theme + "_theme/" + name + ".webp",
      ),
    );
  }
});
