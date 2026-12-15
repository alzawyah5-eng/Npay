import { expect } from "@playwright/test";
import { createHash } from "node:crypto";
import { loadEnvFile } from "node:process";
import path from "node:path";
import { test } from "./admin-server";

test("wallet row top-up and recovery use the selected wallet, keep the retry reference and change balances only on posting", async ({
  page,
  adminOrigin,
}) => {
  const admin = {
    id: "fixture-admin",
    role: "admin",
    name: "Fixture admin",
    email: "test@example.invalid",
  };
  type Movement = {
    id: string;
    kind: string;
    amountMinor: string;
    status: string;
    version: number;
    topupId: null;
    journalId: string | null;
  };
  const movements = new Map<string, Movement>();
  let balance = 1000n;
  let treasury = 5000n;
  let loseFirstResponse = true;
  await page.route("**/v1/admin/**", async (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname.slice("/v1/admin/".length);
    const reply = (json: object, status = 200) =>
      route.fulfill({ json, status });
    if (path === "me") return reply(admin);
    if (path === "agents") return reply({ agents: [] });
    if (path === "finxplor/drafts/monitoring")
      return reply({ jobs: [], transfers: [], audit: [] });
    if (path === "workspace/wallets")
      return reply({
        organization: "Fixture organization",
        treasuryMinor: treasury.toString(),
        nextCursor: null,
        items: ["First", "Second", "Inactive"].map((code) => ({
          id: code,
          code,
          status: code === "Inactive" ? "SUSPENDED" : "ACTIVE",
          accountId: null,
          availableMinor: code === "Second" ? balance.toString() : "0",
          reservedMinor: "0",
          limitMinor: "8000",
        })),
      });
    if (path === "workspace/wallets/Second/activity")
      return reply({ allocations: [...movements.values()], reservations: [] });
    const match =
      /^workspace\/wallets\/Second\/allocations\/([a-f0-9-]{36})$/.exec(path);
    if (!match || req.method() !== "POST") return route.abort();
    const id = match[1],
      body = req.postDataJSON(),
      current = movements.get(id);
    if (["ALLOCATE", "RECOVER"].includes(body.action)) {
      expect(body.operatorToken).toBe("fixture-maker-proof");
      if (current) {
        expect(current.amountMinor).toBe(body.amountMinor);
        expect(current.kind).toBe(body.action);
      } else {
        movements.set(id, {
          id,
          kind: body.action,
          amountMinor: body.amountMinor,
          status: "REQUESTED",
          version: 1,
          topupId: null,
          journalId: null,
        });
      }
      if (loseFirstResponse) {
        loseFirstResponse = false;
        return reply(
          { message: "Outcome unavailable. Retry this reference." },
          503,
        );
      }
    } else {
      expect(current).toBeDefined();
      expect(body.version).toBe(current!.version);
      if (body.action === "approve") {
        expect(body.operatorToken).toBe("fixture-checker-proof");
        expect(current!.status).toBe("REQUESTED");
        current!.status = "APPROVED";
      } else {
        expect(body.action).toBe("post");
        expect(current!.status).toBe("APPROVED");
        const amount =
          BigInt(current!.amountMinor) *
          (current!.kind === "ALLOCATE" ? 1n : -1n);
        balance += amount;
        treasury -= amount;
        current!.status = "POSTED";
        current!.journalId = "synthetic-journal-" + id;
      }
      current!.version++;
    }
    return reply({ status: movements.get(id)!.status });
  });
  await page.goto(adminOrigin + "/#wallets");
  const row = page
    .getByRole("row")
    .filter({ has: page.getByRole("button", { name: "Second", exact: true }) });
  const manage = row.getByRole("button", { name: "Manage wallet" });
  await expect(manage).toBeVisible();
  await expect(
    page
      .getByRole("row")
      .filter({ hasText: "Inactive" })
      .getByRole("button", { name: "Top up", exact: true }),
  ).toHaveCount(0);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const gap = await page
      .locator(".wallet-register")
      .evaluate(
        (el) =>
          el.querySelector(".filters")!.getBoundingClientRect().top -
          el.querySelector(".data-list")!.getBoundingClientRect().bottom,
      );
    expect(gap).toBeGreaterThanOrEqual(16);
  }
  const dialog = page.getByRole("dialog");
  for (const recovery of [false, true]) {
    if (recovery) {
      await manage.click();
      await dialog
        .getByRole("button", { name: "Recover unused capacity" })
        .click();
    } else {
      await row.getByRole("button", { name: "Top up", exact: true }).click();
    }
    await expect(
      dialog.getByText("Second", { exact: true }).first(),
    ).toBeVisible();
    const amount = dialog.getByLabel("Amount in AED");
    const send = dialog.getByRole("button", {
      name: recovery ? "Recover unused capacity" : "Request top-up",
      exact: true,
    });
    await dialog.locator("input[name=proof]").fill("fixture-maker-proof");
    if (!recovery) {
      await amount.fill("0.001");
      await send.click();
      await expect(dialog.getByRole("alert")).toContainText(
        "positive AED amount",
      );
      expect(movements.size).toBe(0);
    }
    await amount.fill(recovery ? "1.02" : "12.34");
    await send.click();
    if (!recovery) {
      await expect(dialog.getByRole("alert")).toContainText(
        "Retry this reference",
      );
      await send.click();
    }
    await expect(dialog).toHaveCount(0);
    expect(movements.size).toBe(recovery ? 2 : 1);
    for (const action of ["Approve allocation", "Post allocation"]) {
      await expect(
        row.getByText(recovery ? "AED 22.34" : "AED 10.00", { exact: true }),
      ).toBeVisible();
      await manage.click();
      await dialog.getByRole("button", { name: action, exact: true }).click();
      await expect(
        dialog.getByText(recovery ? "AED 1.02" : "AED 12.34", { exact: true }),
      ).toBeVisible();
      await dialog.locator("input[name=proof]").fill("fixture-checker-proof");
      await dialog.getByRole("button", { name: action, exact: true }).click();
      await expect(dialog).toHaveCount(0);
    }
    await expect(
      row.getByText(recovery ? "AED 21.32" : "AED 22.34", { exact: true }),
    ).toBeVisible();
  }
});

test("seeded admin reads all four operational registers through the running backend", async ({
  page,
  loginOrigin,
}) => {
  loadEnvFile(path.resolve("../backend/.env"));
  await page.goto(loginOrigin, { waitUntil: "domcontentloaded" });
  await page
    .getByLabel("Email", { exact: true })
    .fill(process.env.NPAY_ADMIN_EMAIL!);
  await page
    .getByLabel("Password", { exact: true })
    .fill(process.env.NPAY_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  for (const [label, endpoint] of [
    ["Agent wallets", "wallets"],
    ["Top-up requests", "topups"],
    ["Customers", "customers"],
    ["KYC review", "kyc"],
  ]) {
    const response = page.waitForResponse(
      (r) => new URL(r.url()).pathname === "/v1/admin/workspace/" + endpoint,
    );
    await page.getByRole("link", { name: label, exact: true }).click();
    expect((await response).status()).toBe(200);
    await expect(page.locator(".cardhead small")).toHaveCount(0);
    await expect(page.getByText("Awaiting an admin API")).toHaveCount(0);
    if (endpoint === "topups")
      await expect(page.getByRole("columnheader", { name: "Actions", exact: true })).toBeVisible();
  }
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(
    page.getByRole("heading", { name: "Admin sign in" }),
  ).toBeVisible();
});

test("wallet enrollment, top-up decisions and incomplete KYC in the connected UI", async ({
  page,
  adminOrigin,
}) => {
  const accountId = "test-account",
    branchId = "test-branch",
    id = "test-wallet",
    requestId = "test-topup", unlinkedRequest = "test-unlinked",
    caseId = "test-case";
  const actor = {
    id: accountId,
    name: "Fixture Agent",
    email: "agent@example.invalid",
    role: "agent",
  };
  const pageData = { organization: "Fixture organization", nextCursor: null };
  let opened = false,
    status = "REQUESTED",
    version = 1,
    caseStatus = "COMPLIANCE_REVIEW", rejection = "";
  let refreshedEvidence = false;
  const fixture = await page.context().newPage();
  await fixture.setContent('<p style="break-after:page">Npay test receipt 1</p><p>Npay test receipt 2</p>');
  const pdf = await fixture.pdf({format:"A5"});
  const receiptHash = (data: Buffer) => createHash("sha256").update(data).digest("hex");
  const pdfDigest = receiptHash(pdf);
  const imageReceipts = await Promise.all((["png","jpeg"] as const).map(async type => {
    const bytes = await fixture.screenshot({type,clip:{x:0,y:0,width:180,height:50}});
    return {id:"receipt-"+type,type,bytes,digest:receiptHash(bytes)};
  }));
  await fixture.close();
  let wrongDigest = true, downloads = 0;
  page.on("download", () => { downloads++; });
  await page.route("**/v1/admin/**", async (route) => {
    const req = route.request(),
      p = new URL(req.url()).pathname.replace("/v1/admin/", "");
    if (p === "me")
      return route.fulfill({
        json: {
          id: "test-admin",
          name: "Fixture Admin",
          email: "admin@example.invalid",
          role: "admin",
        },
      });
    if (p === "agents") return route.fulfill({ json: { agents: [actor] } });
    if (p === "workspace/wallets")
      return route.fulfill({
        json: {
          ...pageData,
          branches: [{ id: branchId, name: "Fixture branch" }],
          treasuryMinor: "2000",
          mobileAgents: [
            { id: "other-account", name: "Other agent", walletAgentId: null },
            { ...actor, walletAgentId: opened ? id : null },
          ],
          items: opened
            ? [
                {
                  id,
                  code: "MAPPED",
                  accountId,
                  status: "ACTIVE",
                  availableMinor: "0",
                  reservedMinor: "0",
                  limitMinor: "12001",
                },
              ]
            : [],
        },
      });
    if (p === "agent-access/"+accountId+"/reference")
      return route.fulfill({json:{issuance:null,activation:{wallet:null,branches:[{id:branchId,name:"Fixture branch"}]}}});
    if (p === "agent-access/recovery" || p === "agent-support") return route.fulfill({json:{items:[]}});
    if (p === "agent-access/"+accountId+"/issue") {
      expect(req.postDataJSON()).toEqual({
        purpose:"activation", identityChecked:true, adminPassword:"fixture-only",
        branchId,
        limitMinor: "12001",
      });
      opened = true;
      return route.fulfill({ json: { wallet:{id,status:"ACTIVE",restricted:false},reference:"x".repeat(43),
        issuance:{id:"fixture-ref",status:"ACTIVE",purpose:"activation",expiresAt:new Date(Date.now()+1800000).toISOString(),issuedAt:new Date().toISOString()} } });
    }
    if (p === "workspace/wallets/" + id + "/activity")
      return route.fulfill({ json: { reservations: [], allocations: [] } });
    if (p === "workspace/topups")
      return route.fulfill({
        json: {
          ...pageData,
          items: [
            {
              id: requestId,
              agent: actor.name,
              createdAt: "2026-12-01T12:00:00Z",
              status,
              amountMinor: "3201",
              version,
              mobile: status === "REQUESTED",
              requesterDocumentRequired: true, receiptDigest: pdfDigest,
              walletAgentId: opened ? id : null,
              journalId: status === "POSTED" ? "journal-test" : null,
              availableActions: status === "REQUESTED" ? ["prepare","reject"] : status === "IN_REVIEW" ? ["approve","reject"] : status === "APPROVED" ? ["post"] : [],
            },
            ...imageReceipts.map(file=>({id:file.id,agent:"Image fixture",createdAt:"2026-12-01T10:00:00Z",status:"REQUESTED",
              amountMinor:"100",version:1,mobile:true,walletAgentId:id,availableActions:["prepare"],requesterDocumentRequired:true,receiptDigest:file.digest})),
            {id: unlinkedRequest, agent: "Unlinked fixture", createdAt: "2026-12-01T11:00:00Z",
              status: rejection ? "REJECTED" : "REQUESTED", amountMinor: "100", version: 1,
              mobile: true, requesterDocumentRequired:true, receiptDigest:null, walletAgentId: null, availableActions: rejection ? [] : ["reject"], reason: rejection},
          ],
        },
      });
    if (p === "workspace/topups/" + requestId + "/receipt")
      return route.fulfill({contentType:"application/pdf", headers:{"X-Receipt-SHA256":pdfDigest},body:pdf});
    for (const file of imageReceipts) if (p === "workspace/topups/"+file.id+"/receipt")
      return route.fulfill({contentType:"image/"+file.type,headers:{"X-Receipt-SHA256":file.digest},
        body:wrongDigest && file.type==="png" ? Buffer.from("mismatched file") : file.bytes});
    if (p === "workspace/topups/" + requestId + "/evidence") {
      const current = refreshedEvidence;
      return route.fulfill({json:{
        requestId, version, currency:"AED", treasuryMinor:current ? "9000" : "0", shortfallMinor:current ? "0" : "3201",
        backingStatus:status === "POSTED" ? "USED_AT_POSTING" : current ? "CURRENT" : "STALE",
        snapshot:{id:current ? "snapshot-current" : "snapshot-old",asOf:new Date().toISOString(),expiresAt:new Date(Date.now()+300000).toISOString(),source:"MOCK_LOCAL",availableMinor:"9000",sha256:"a".repeat(64)},
        recentFunding:[{id:"funding-fixture",verifiedAt:new Date().toISOString(),amountMinor:"9000",source:"MOCK_LOCAL",sha256:"b".repeat(64),issuanceJournalId:current ? "credit-fixture" : null}]
      }});
    }
    if (p === "workspace/topups/" + unlinkedRequest + "/reject") {
      expect(req.postDataJSON()).toEqual({version: 1, reason: "Duplicate funding request"});
      rejection = req.postDataJSON().reason;
      return route.fulfill({json:{status:"REJECTED"}});
    }
    if (p.startsWith("workspace/topups/" + requestId + "/")) {
      const action = p.split("/").at(-1)!;
      const next: Record<string, string> = {
        prepare: "IN_REVIEW",
        approve: "APPROVED",
        post: "POSTED",
      };
      expect(req.postDataJSON()).toEqual({
        version,
        ...(action === "post" ? {reviewedSnapshotId:"snapshot-current"} : {}),
        reviewedReceiptDigest: pdfDigest,
        operatorToken:
          action === "prepare"
            ? "synthetic-maker-proof"
            : "synthetic-checker-proof",
      });
      status = next[action];
      version++;
      return route.fulfill({ json: { status } });
    }
    if (p === "workspace/kyc")
      return route.fulfill({
        json: {
          ...pageData,
          items: [
            {
              id: caseId,
              uinSuffix: "abcde123",
              agent: "Fixture agent",
              status: caseStatus,
              version: 1,
              validUntil: "2035-12-01",
              screeningClear: false,
              hasConsent: true,
              phoneVerified: true,
              documents: ["front"],
              checks: [],
            },
          ],
        },
      });
    if (p === "workspace/kyc/" + caseId + "/decision") {
      expect(req.postDataJSON()).toEqual({
        version: 1,
        operatorToken: "synthetic-reviewer-proof",
        decision: "CHANGES_REQUIRED",
        reason: "Back image required",
        corrections: [{ type: "DOCUMENT_SIDE", key: "back", reason: "Back image required" }],
      });
      caseStatus = "CHANGES_REQUIRED";
      return route.fulfill({ json: { status: caseStatus } });
    }
    if (p === "finxplor/drafts/monitoring")
      return route.fulfill({
        json: {
          environment: "sandbox",
          executionEnabled: false,
          jobs: [],
          audit: [],
          transfers: [],
        },
      });
    if (p === "finxplor/drafts") return route.fulfill({ json: { drafts: [] } });
    if (p.endsWith("/alerts")) return route.fulfill({ json: { alerts: [] } });
    return route.abort();
  });
  await page.goto(adminOrigin + "/#wallets");
  await page.getByRole("link", { name: "Activate wallet on the Agents page" }).click();
  const activation = page.locator(".agent-assistance");
  await activation.getByLabel("Agent", {exact:true}).selectOption(accountId);
  await activation.getByLabel("Authorized transaction limit in AED").fill("120.01");
  await activation.getByText("Enter password", {exact:true}).click();
  await activation.getByLabel("Confirm administrator password").fill("fixture-only");
  await activation.getByRole("checkbox").click();
  await expect(activation.getByRole("status")).toContainText("Wallet active.");
  await page.getByRole("link", { name:"Agent wallets",exact:true }).click();
  let dialog = page.getByRole("dialog");
  await page.getByRole("button", { name: actor.name, exact: true }).click();
  await expect(dialog.getByText("No reservations recorded")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".wallet-register .cardhead button")).toHaveText("Refresh");
  await page.getByRole("link", { name: "Top-up requests", exact: true }).click();
  const fundingRow = page.getByRole("row").filter({has: page.getByRole("button", {name: requestId, exact: true})});
  const unlinkedRow = page.getByRole("row").filter({hasText:"Unlinked fixture"});
  for (const file of imageReceipts) {
    await page.getByRole("row").filter({hasText:file.id}).getByRole("button",{name:"Prepare allocation"}).click();
    dialog = page.getByRole("dialog");
    const check = dialog.getByRole("checkbox",{name:/I checked the receipt/});
    if (file.type === "png") {
      await expect(dialog.getByText("The receipt preview is unavailable.")).toBeVisible();
      await expect(check).toBeDisabled();
      await expect(dialog.getByRole("button",{name:"Download receipt"})).toHaveCount(0);
      wrongDigest = false;
      await dialog.getByRole("button",{name:"Retry preview"}).click();
    }
    await expect(dialog.getByRole("img",{name:"Agent’s payment receipt"})).toBeVisible();
    await check.check();
    await expect(check).toHaveCSS("accent-color","rgb(22, 101, 72)");
    await page.keyboard.press("Escape");
  }
  expect(downloads).toBe(0);
  await expect(unlinkedRow.getByRole("button", {name:"Prepare allocation"})).toHaveCount(0);
  await unlinkedRow.getByRole("button", {name:"Reject request"}).click();
  dialog = page.getByRole("dialog");
  await expect(dialog.locator("input[name=proof]")).toHaveCount(0);
  await dialog.getByLabel("Rejection reason").fill("Duplicate funding request");
  await dialog.getByRole("button", {name:"Reject request"}).click();
  await unlinkedRow.getByRole("button", {name:"View details"}).click();
  await expect(dialog.getByText("Duplicate funding request")).toBeVisible();
  await page.keyboard.press("Escape");
  for (const [label, token] of [
    ["Prepare allocation", "synthetic-maker-proof"],
    ["Approve allocation", "synthetic-checker-proof"],
    ["Post allocation", "synthetic-checker-proof"],
  ]) {
    await fundingRow.getByRole("button", { name: label, exact: true }).click();
    dialog = page.getByRole("dialog");
    await dialog.locator("input[name=proof]").fill(token);
    const checkedReceipt=dialog.getByRole("checkbox",{name:/I checked the receipt/});
    await expect(dialog.getByRole("button",{name:label,exact:true})).toBeDisabled();
    await expect(dialog.getByRole("img",{name:"Receipt page 1"}).locator("canvas")).toBeVisible();
    if (label === "Approve allocation") {
      await dialog.getByRole("button",{name:"Next",exact:true}).click();
      await expect(dialog.getByRole("img",{name:"Receipt page 2"}).locator("canvas")).toBeVisible();
      await expect(dialog.getByText("Page 2 of 2")).toBeVisible();
    }
    if (label === "Post allocation") {
      expect(downloads).toBe(0);
      const [download] = await Promise.all([page.waitForEvent("download"),dialog.getByRole("button",{name:"Download receipt"}).click()]);
      expect(download.suggestedFilename()).toBe("top-up-"+requestId+".pdf");
    }
    await checkedReceipt.check();
    if (label === "Post allocation") {
      const confirm = dialog.getByRole("button",{name:label,exact:true});
      await expect(dialog.getByText(/Expired. Treasury needs/)).toBeVisible();
      await expect(confirm).toBeDisabled();
      await dialog.getByText(/Recent treasury funding records/).click();
      await expect(dialog.getByText("No credit posted")).toBeVisible();
      refreshedEvidence = true;
      await dialog.getByRole("button",{name:"Refresh evidence"}).click();
      await expect(dialog.getByText("Current and reconciled")).toBeVisible();
      await expect(confirm).toBeDisabled();
      await dialog.getByRole("checkbox",{name:"I reviewed the funding evidence for this allocation."}).check();
    }
    await dialog.getByRole("button", { name: label, exact: true }).click();
    await expect(dialog).toHaveCount(0);
  }
  await fundingRow.getByRole("button", { name: "View details", exact: true }).click();
  await expect(
    page.getByRole("dialog").getByText("journal-test"),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Agent wallets", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "All wallets", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "KYC review", exact: true }).click();
  await page.getByRole("button", { name: /abcde123/ }).click();
  dialog = page.getByRole("dialog");
  await expect(dialog.locator("option[value=APPROVED]")).toBeEnabled();
  await dialog
    .getByRole("combobox", { name: "Decision", exact: true })
    .selectOption("CHANGES_REQUIRED");
  await dialog.getByLabel("Decision reason").fill("Back image required");
  await dialog.getByLabel("Back of Emirates ID").check();
  await expect(dialog.getByLabel("Back of Emirates ID correction reason")).toHaveCount(0);
  await dialog.locator("input[name=proof]").fill("synthetic-reviewer-proof");
  await dialog.getByRole("button", { name: "Send correction request" }).click();
  await expect(
    page.getByRole("cell", { name: "CHANGES REQUIRED" }),
  ).toBeVisible();
});
