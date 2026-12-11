import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(120000);
  page.setDefaultNavigationTimeout(120000);
  const svg = readFileSync(new URL("../public/branding/npay-loader.svg", import.meta.url), "utf8");
  await page.setContent(`<div style="width:160px">${svg}</div>`);
  const piece = page.locator(".p0");
  const initial = await piece.evaluate(el => getComputedStyle(el).transform);
  await page.waitForFunction(start => getComputedStyle(document.querySelector(".p0")).transform !== start, initial);
  await page.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(await piece.evaluate(el => getComputedStyle(el).animationName), "none");
  assert.equal(await piece.evaluate(el => getComputedStyle(el).transform), "none");
  console.log("Browser N animation moves and respects reduced motion.");

  let release;
  const pending = new Promise(resolve => { release = resolve; });
  await page.route("**/v1/admin/me", async route => {
    await pending;
    await route.fulfill({ status: 401, contentType: "application/json", body: "{}" });
  });
  await page.goto("http://127.0.0.1:3000", { waitUntil: "domcontentloaded" });
  await page.locator(".npay-startup .npay-loader").waitFor();
  await page.waitForFunction(() => [...document.images].some(i => i.src.endsWith("npay-loader.svg") && i.complete && i.naturalWidth > 0));
  release();
  await page.getByRole("button", { name: "Sign in", exact: true }).waitFor();
  console.log("Admin session loading displays the N, then opens sign-in.");
} finally {
  await browser.close();
}
