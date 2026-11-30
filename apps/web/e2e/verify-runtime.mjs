#!/usr/bin/env node
/**
 * Browser verification of the REAL runtime (Pyodide in a Web Worker, SharedArrayBuffer RPC, Babylon
 * renderer). Needs network access (Pyodide is loaded from jsDelivr unless VITE_PYODIDE_BASE_URL is
 * set) and Playwright, which is not a project dependency:
 *
 *   npm install --no-save --no-package-lock playwright
 *   npx playwright install chromium
 *   pnpm dev                      # or: pnpm build && pnpm preview
 *   VERDANT_URL=http://127.0.0.1:5173 pnpm e2e
 *
 * Exits non-zero on the first failed check.
 */
import { chromium } from "playwright";

const URL_UNDER_TEST = process.env.VERDANT_URL ?? "http://127.0.0.1:5173";
const checks = [];
const check = (name, ok, detail = "") => { checks.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`); };

const browser = await chromium.launch();
const page = await browser.newPage();
const pageErrors = [];
page.on("pageerror", error => pageErrors.push(error.message));
await page.goto(URL_UNDER_TEST);

check("page is cross-origin isolated", await page.evaluate(() => crossOriginIsolated === true && typeof SharedArrayBuffer !== "undefined"));

// Preload: Python becomes ready without pressing Run.
await page.getByText("Python ready").waitFor({ timeout: 120_000 });
check("Python preloads on page load (no Run pressed)", true);

const editor = page.locator(".cm-content").first();
async function setProgram(source) {
  await editor.click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.insertText(source);
}
async function run(source) {
  await setProgram(source);
  // Observe this Run's state transitions; do not accept a terminal label left by a prior Run.
  const completion = page.evaluate(() => new Promise((resolve, reject) => {
    const element = document.querySelector(".code-window__state");
    if (!element) { reject(new Error("Runtime status element was not found")); return; }
    const initial = element.textContent ?? "";
    let sawActive = false;
    const observer = new MutationObserver(() => {
      const current = element.textContent ?? "";
      if (/Loading|Running/.test(current)) sawActive = true;
      if (/Completed|Error|Stopped/.test(current) && (sawActive || current !== initial)) {
        observer.disconnect();
        clearTimeout(timeout);
        resolve(current);
      }
    });
    const timeout = setTimeout(() => {
      observer.disconnect();
      reject(new Error("Timed out waiting for this Run to finish"));
    }, 60_000);
    observer.observe(element, { childList: true, subtree: true, characterData: true });
  }));
  await page.getByRole("button", { name: "Run" }).click();
  const completedStatus = await completion;
  return { status: String(completedStatus), output: await page.locator(".code-window__console").innerText().catch(() => "") };
}

let result = await run("for step in range(3):\n    print(step)\n");
check("range(3) prints 0, 1, 2", result.status.startsWith("Completed") && result.output.trim().split("\n").join(",") === "0,1,2", result.output);

result = await run("for step in range(3):\n    move(North)\n");
check("three move(North) calls complete, Actions: 3", result.status.startsWith("Completed") && (await page.getByText("Actions: 3").count()) > 0);

result = await run("for step in range(4):\n    move(North)\n");
check("wrap-around action completes after its flight, Actions: 4", result.status.startsWith("Completed") && (await page.getByText("Actions: 4").count()) > 0);

result = await run("print('leftover' in globals())\n");
check("namespace is fresh on every Run", result.output.includes("False"));

result = await run("import os\n");
check("imports are rejected", result.status.startsWith("Error"));

result = await run("harvest()\n");
check("a locked API reports APILockedError", result.status.startsWith("Error"));

// Stop while Python waits for an animation, then Run again.
await setProgram("for step in range(100):\n    move(North)\n");
await page.getByRole("button", { name: "Run" }).click();
await page.waitForTimeout(600);
await page.getByRole("button", { name: "Stop" }).click();
await page.waitForFunction(() => /Stopped/.test(document.querySelector(".code-window__state")?.textContent ?? ""), null, { timeout: 10_000 });
check("Stop works while an action is animating", true);
result = await run("print('still alive')\n");
check("a Run after Stop works", result.output.includes("still alive"));

// Repeated Stop must remain safe, and Step must advance one Game API call at a time.
await setProgram("for step in range(100):\n    move(North)\n");
await page.getByRole("button", { name: "Run" }).click();
await page.waitForTimeout(550);
await page.getByRole("button", { name: "Stop" }).evaluate(button => {
  for (let index = 0; index < 5; index += 1) button.click();
});
await page.waitForFunction(() => /Stopped/.test(document.querySelector(".code-window__state")?.textContent ?? ""), null, { timeout: 10_000 });
result = await run("print('runtime recovered')\n");
check("repeated Stop leaves the runtime usable", result.output.includes("runtime recovered"));

await setProgram("for step in range(3):\n    move(North)\n");
await page.getByRole("button", { name: "Step" }).click();
await page.waitForFunction(() => /Paused/.test(document.querySelector(".code-window__state")?.textContent ?? ""), null, { timeout: 10_000 });
check("Step executes one Game API call then pauses", (await page.getByText("Actions: 1").count()) > 0);
await page.getByRole("button", { name: "Step" }).click();
await page.waitForFunction(() => /Paused/.test(document.querySelector(".code-window__state")?.textContent ?? ""), null, { timeout: 10_000 });
check("second Step advances exactly one more action", (await page.getByText("Actions: 2").count()) > 0);
await page.getByRole("button", { name: "Step" }).click();
await page.waitForFunction(() => /Paused/.test(document.querySelector(".code-window__state")?.textContent ?? ""), null, { timeout: 10_000 });
check("third Step advances the final action", (await page.getByText("Actions: 3").count()) > 0);
await page.getByRole("button", { name: "Step" }).click();
await page.waitForFunction(() => /Completed/.test(document.querySelector(".code-window__state")?.textContent ?? ""), null, { timeout: 10_000 });
check("one final Step resumes Python after its last API call", true);

// Smart Tab: accepts an open suggestion instead of indenting.
await setProgram("mov");
await page.keyboard.press("Control+Space");
await page.waitForSelector(".cm-tooltip-autocomplete", { timeout: 5_000 });
await page.keyboard.press("Tab");
const text = await editor.innerText();
check("Tab accepts the autocomplete suggestion", text.includes("move()") && !/^\s+mov/.test(text), text.trim());

check("no uncaught page errors", pageErrors.length === 0, pageErrors.join(" | "));
await browser.close();
process.exit(checks.every(c => c.ok) ? 0 : 1);
