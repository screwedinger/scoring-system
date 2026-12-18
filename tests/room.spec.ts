import { test, expect, type Page } from "@playwright/test";
test("ten seats, two approved phones, private projector, retries, late receipt, correction and archives", async ({
  page: host,
  browser,
  baseURL,
}) => {
  const a = await browser.newContext({ baseURL }),
    b = await browser.newContext({ baseURL }),
    projector = await browser.newContext({ baseURL });
  const phoneA = await a.newPage(),
    phoneB = await b.newPage(),
    screen = await projector.newPage();
  await host.goto("/host");
  await host.getByRole("button", { name: "Create room" }).click();
  await host.getByRole("button", { name: /Menu/ }).click();
  const room = host.getByRole("button", { name: /^Room [A-F0-9]{8}$/ });
  const code = (await room.innerText()).split(" ")[1];
  await expect(host.locator("[data-seat]")).toHaveCount(10);
  await room.click();
  async function join(phone: Page, team: string) {
    await phone.goto("/join/" + code);
    await expect(
      phone.getByRole("combobox"),
      await phone.locator("body").innerText(),
    ).toBeVisible();
    await phone.getByRole("combobox").selectOption(team);
    await phone.getByRole("button", { name: "Request approval" }).click();
    await expect(phone.getByText("Waiting for approval")).toBeVisible();
    await host
      .getByRole("button", { name: "Approve Team " + team, exact: true })
      .click();
    await expect(
      phone.getByRole("heading", { name: "Question 1" }),
    ).toBeVisible();
  }
  await join(phoneA, "9");
  await join(phoneB, "10");
  await screen.goto("/display/" + code);
  await host.getByRole("button", { name: "Close", exact: true }).click();
  await host.getByRole("button", { name: /Open pounces/ }).click();
  await phoneA.getByRole("button", { name: "Pounce", exact: true }).click();
  await expect(phoneA.getByRole("status")).toHaveText("Pounce recorded");
  const key = await phoneA.evaluate(
    (code) => localStorage.getItem("phone:" + code)!,
    code,
  );
  const headers = { Authorization: "Bearer " + key },
    url = "/api/rooms/" + code;
  const state = await (await phoneA.request.get(url, { headers })).json();
  const retry = await phoneA.request.post(url, {
    headers,
    data: { op: "pounce", qid: state.qid },
  });
  expect((await retry.json()).id).toBe(state.receipt.id);
  await a.setOffline(true);
  await expect(phoneA.getByText(/Connection error/)).toBeVisible();
  await a.setOffline(false);
  await phoneA.reload();
  await expect(phoneA.getByRole("status")).toHaveText("Pounce recorded");
  const publicState = await (await screen.request.get(url)).json();
  expect(publicState.receipt).toBeUndefined();
  expect(publicState.teams[0].score).toBeUndefined();
  expect(publicState).not.toHaveProperty("pounces");
  await expect(
    screen.getByRole("heading", { name: "Pounce", exact: true }),
  ).toBeVisible();
  await host.getByRole("button", { name: /Close pounces/ }).click();
  await expect(phoneB.getByRole("status")).toHaveText("Too late");
  const keyB = await phoneB.evaluate(
    (code) => localStorage.getItem("phone:" + code)!,
    code,
  );
  const late = await phoneB.request.post(url, {
    headers: { Authorization: "Bearer " + keyB },
    data: { op: "pounce", qid: state.qid },
  });
  expect(late.status()).toBe(409);
  await expect(
    host.locator('[data-seat="9"]').getByText(/ineligible/),
  ).toBeDisabled();
  await host
    .locator('[data-seat="1"]')
    .getByRole("button", { name: /Select bounce/ })
    .click();
  await expect(host.locator('[data-seat="1"]')).toContainText("Selected");
  await host.getByRole("button", { name: /Review awards/ }).click();
  await expect(host.getByText("Commit preview")).toBeVisible();
  await host.getByRole("button", { name: /Commit scores/ }).click();
  await expect(host.locator('[data-seat="9"] .score')).toHaveText("15");
  await host.getByRole("button", { name: "Edit Team 9", exact: true }).click();
  await host.getByLabel("Exact adjustment").fill("5");
  await host.getByLabel("Reason").fill("QM ruling");
  await host.getByRole("button", { name: "Apply adjustment" }).click();
  await expect(host.locator('[data-seat="9"] .score')).toHaveText("20");
  await host.getByRole("button", { name: /Menu/ }).click();
  await host.getByRole("button", { name: "Question history" }).click();
  await expect(host.locator(".lower")).toContainText("QM ruling");
  await host.getByRole("button", { name: "Close dialog" }).click();
  await host.getByRole("button", { name: /Menu/ }).click();
  await host.getByRole("button", { name: "Setup" }).click();
  await host.getByRole("button", { name: "Reveal standings" }).click();
  await expect(
    screen.getByRole("listitem").filter({ hasText: "Team 9" }),
  ).toContainText("20");
  await host.getByRole("button", { name: "Close dialog" }).click();
  for (const [name, ext] of [
    ["Export CSV", "csv"],
    ["Archive JSON", "json"],
  ]) {
    await host.getByRole("button", { name: /Menu/ }).click();
    const saved = host.waitForEvent("download");
    await host.getByRole("button", { name }).click();
    const dl = await saved;
    expect(dl.suggestedFilename()).toMatch(new RegExp(ext + "$"));
    const stream = await dl.createReadStream();
    let data = "";
    for await (const chunk of stream!) data += chunk;
    expect(data).toContain("QM ruling");
  }
  await host.getByRole("button", { name: /Next question/ }).click();
  await expect(host.locator(".strip")).toContainText("Team 2");
  await Promise.all([a.close(), b.close(), projector.close()]);
});
test("offline keyboard, dialog isolation, reverse rotation and persistence", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Menu/ }).click();
  await page.getByRole("button", { name: "Setup" }).click();
  await page.getByRole("button", { name: "10 teams" }).click();
  await page.keyboard.press("Escape");
  await page.locator("h1").click();
  await page.keyboard.press("Enter");
  await page.keyboard.press("9");
  await page.keyboard.press("0");
  await page.getByRole("button", { name: "Edit Team 1", exact: true }).click();
  await page.getByLabel("Team name").fill("Alpha");
  await page.getByLabel("Team name").press("Enter");
  await expect(page.locator(".strip")).toContainText("Pounce");
  await page.reload();
  await expect(page.locator('[data-seat="10"]')).toContainText(
    "Pounce recorded",
  );
  await page.locator("h1").click();
  await page.keyboard.press("Enter");
  await page.keyboard.press("1");
  await page.keyboard.press("Enter");
  await page.keyboard.press("9");
  await page.keyboard.press("Enter");
  await expect(page.locator('[data-seat="9"] .score')).toHaveText("-10");
  await expect(page.locator('[data-seat="10"] .score')).toHaveText("15");
  await page.getByRole("button", { name: /Menu/ }).click();
  await page.getByRole("button", { name: "Setup" }).click();
  await page.getByRole("button", { name: "Switch to round 2" }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".strip")).toContainText("DirectTeam 10");
});
