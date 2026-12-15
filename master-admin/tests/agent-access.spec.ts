import { expect } from "@playwright/test";
import { test } from "./admin-server";

test("an administrator opens a wallet and issues the mobile reference with one identity confirmation", async ({ page, adminOrigin }) => {
  const agent = { id: "ab888888-8888-4888-8888-888888888888", name: "Activation fixture", email: "activate@example.invalid", role: "agent" };
  const branchId = "bc888888-8888-4888-8888-888888888888";
  const mutations: string[] = [];
  await page.route("**/v1/admin/**", async route => {
    const request = route.request(), url = new URL(request.url());
    const path = url.pathname.slice("/v1/admin/".length);
    if (request.method() === "POST") mutations.push(path);
    if (path === "me") return route.fulfill({json:{id:"admin",name:"Local admin",role:"admin",email:"admin@example.invalid"}});
    if (path === "agents") return route.fulfill({json:{agents:[agent]}});
    if (path.endsWith("/reference")) {
      expect(url.searchParams.get("purpose")).toBe("activation");
      return route.fulfill({json:{issuance:null,activation:{wallet:null,branches:[{id:branchId,name:"Dubai"}]}}});
    }
    if (path.endsWith("/issue")) {
      expect(request.postDataJSON()).toEqual({identityChecked:true,purpose:"activation",adminPassword:"fixture-confirmation",branchId,limitMinor:"12345"});
      return route.fulfill({json:{wallet:{id:"wallet",status:"ACTIVE",restricted:false}, reference:"a".repeat(43),
        issuance:{id:"reference",purpose:"activation",status:"ACTIVE",expiresAt:new Date(Date.now()+1800000).toISOString(),issuedAt:new Date().toISOString()}}});
    }
    return route.fulfill({json:{items:[],jobs:[],transfers:[],audit:[]}});
  });
  await page.goto(adminOrigin);
  await page.getByRole("link",{name:"Agents",exact:true}).click();
  const card = page.locator(".agent-assistance");
  await card.getByLabel("Agent",{exact:true}).selectOption(agent.id);
  const submit = card.getByRole("checkbox");
  await expect(submit).toBeDisabled();
  await expect(card.getByLabel("Branch",{exact:true})).toHaveValue(branchId);
  const limit = card.getByLabel("Authorized transaction limit in AED");
  const enterPassword = card.getByText("Enter password", {exact:true});
  for (const refresh of ["panel", "browser"]) {
    await expect(limit).toHaveValue("");
    await expect(limit).toHaveAttribute("type", "number");
    await expect(card.locator('input[type="password"]')).toHaveCount(0);
    await limit.fill("50.25");
    await enterPassword.click();
    await card.getByLabel("Confirm administrator password").fill("temporary-confirmation");
    if (refresh === "browser") {
      await page.reload();
      await card.getByLabel("Agent",{exact:true}).selectOption(agent.id);
    } else {
      await card.getByRole("button",{name:"Refresh",exact:true}).click();
    }
  }
  await expect(limit).toHaveValue("");
  await expect(card.locator('input[type="password"]')).toHaveCount(0);
  await limit.fill("123.45");
  await enterPassword.click();
  await expect(card.getByLabel("Confirm administrator password")).toHaveValue("");
  await card.getByLabel("Confirm administrator password").fill("fixture-confirmation");
  expect(mutations).toEqual([]);
  await submit.click();
  await expect(card.getByLabel("Private reference for "+agent.email)).toHaveValue("a".repeat(43));
  await expect(card.getByRole("status")).toContainText("Wallet active.");
  await expect(card.getByLabel("Authorized transaction limit in AED")).toHaveCount(0);
  expect(mutations).toEqual(["agent-access/"+agent.id+"/issue"]);
});

test("review a recovery, confirm identity and password, copy the one-time reference and revoke it", async ({
  page,
  adminOrigin,
  context,
}) => {
  const id = "25888888-8888-4888-8888-888888888888";
  const agent = {
    id,
    name: "Recovery fixture",
    email: "agent@example.invalid",
    role: "agent",
  };
  const issued = {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    purpose: "recovery",
    status: "ACTIVE",
    issuedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 1800000).toISOString(),
  };
  let current: typeof issued | null = null;
  const reference = "T".repeat(43);
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: adminOrigin,
  });
  await page.route("**/v1/admin/**", async (route) => {
    const request = route.request(),
      path = new URL(request.url()).pathname.slice("/v1/admin/".length);
    const reply = (json: object, status = 200) =>
      route.fulfill({ json, status });
    if (path === "me")
      return reply({
        id: "admin",
        name: "Fixture admin",
        email: "admin@example.invalid",
        role: "admin",
      });
    if (path === "agents") return reply({ agents: [agent] });
    if (path === "finxplor/drafts/monitoring")
      return reply({ jobs: [], transfers: [], audit: [] });
    if (path === "agent-support")
      return reply({ items: [{ id: "case-1", agent: agent.name, category: "wallet", reference: null }] });
    if (path === "agent-support/case-1")
      return reply({ description: "Fixture support message" });
    if (path === "agent-access/recovery")
      return reply({ items: [{ ...agent, requestedAt: issued.issuedAt }] });
    if (path === "agent-access/" + id + "/reference")
      return reply({ issuance: current });
    if (path === "agent-access/" + id + "/issue") {
      const b = request.postDataJSON();
      if (b.adminPassword !== "fixture-confirmation")
        return reply({ code: "ADMIN_CONFIRMATION_FAILED" }, 403);
      expect(b).toMatchObject({ identityChecked: true, purpose: "recovery" });
      current = issued;
      return reply({ reference, issuance: current });
    }
    if (path === "agent-access/" + id + "/revoke") {
      expect(request.postDataJSON().issuanceId).toBe(issued.id);
      current = { ...issued, status: "REVOKED" };
      return reply({ issuance: current });
    }
    return reply({ items: [] });
  });
  await page.goto(adminOrigin);
  await page.getByRole("link", { name: "Staff & security" }).click();
  await expect(page.getByRole("heading", { name: "Current administrator" })).toBeVisible();
  const card = page.locator(".agent-assistance");
  await expect(card).toHaveCount(0);
  await page.getByRole("link", { name: "Agents", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Agent directory" })).toBeVisible();
  await expect(card.getByRole("heading", { name: "Agent access & support" })).toBeVisible();
  await card.getByRole("button", { name: /case-1/ }).click();
  await expect(card.getByText("Fixture support message")).toBeVisible();
  await card.getByRole("button", { name: "Review request" }).click();
  const issue = card.getByRole("button", { name: "Issue private reference" });
  await expect(issue).toBeVisible();
  await expect(issue).toBeDisabled();
  const check = card.getByRole("checkbox");
  await check.check();
  await expect(check).toHaveCSS("width", "18px");
  await expect(check).toHaveCSS("height", "18px");
  const label = await check.locator("..").boundingBox(),
    box = await check.boundingBox();
  expect(Math.abs(label!.x - box!.x)).toBeLessThan(3);
  await card.getByText("Enter password", {exact:true}).click();
  await card.getByLabel("Confirm administrator password").fill("wrong");
  await issue.click();
  await expect(card.getByRole("alert")).toContainText(
    "password you use to sign in",
  );
  await card
    .getByLabel("Confirm administrator password")
    .fill("fixture-confirmation");
  await issue.click();
  const secret = card.getByLabel("Private reference for agent@example.invalid");
  await expect(secret).toHaveValue(reference);
  await card.getByRole("button", { name: "Copy reference" }).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(reference);
  await card.getByRole("button", { name: "Hide reference" }).click();
  await expect(secret).toHaveCount(0);
  await card.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(
    card.getByRole("button", { name: "Replace private reference" }),
  ).toBeVisible();
  await expect(secret).toHaveCount(0);
  await card.getByText("Enter password", {exact:true}).click();
  await card
    .getByLabel("Confirm administrator password")
    .fill("fixture-confirmation");
  await card.getByRole("button", { name: "Revoke reference" }).click();
  await expect(card.getByRole("status")).toHaveText("Reference revoked.");
  await expect(issue).toBeVisible();
  await page.setViewportSize({ width: 375, height: 740 });
  const size = await card.evaluate((el) => ({
    width: el.clientWidth,
    actual: el.scrollWidth,
  }));
  expect(size.actual).toBeLessThanOrEqual(size.width);
});
