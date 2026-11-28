import { expect, test, type Page } from "@playwright/test";
import { t } from "../src/i18n/index.ts";

let counter = 0;

/** Registers a new account and founds a house; usernames are unique per project and run. */
async function signUp(page: Page, projectName: string, houseName: string) {
  const username = `${projectName}_${Date.now().toString(36)}_${++counter}`;
  await page.goto("/");
  await page.getByRole("button", { name: t("auth.newAccount") }).click();
  await page.getByLabel(t("auth.username")).fill(username);
  await page.getByLabel(t("auth.password")).fill("heslo-pro-test");
  await page.getByRole("button", { name: t("auth.register") }).click();
  await page.getByLabel(t("join.houseName")).fill(houseName);
  await page.getByRole("button", { name: t("join.submit") }).click();
  await expect(page.getByRole("heading", { level: 1, name: t("app.title") })).toBeVisible();
  await expect(page.getByText(t("panel.myDistrict"))).toBeVisible();
  return username;
}

test("shows the top bar, the map, the district panel and the production strip", async ({ page }, testInfo) => {
  await signUp(page, testInfo.project.name, "Rod Prvních");
  await expect(page.getByText(t("city.state.peace"))).toBeVisible();
  await expect(page.getByRole("img", { name: t("city.map") }).locator("canvas")).toBeVisible();
  await expect(page.getByText(t("strip.title"))).toBeVisible();
});

test("keeps controls at least 44 px tall", async ({ page }, testInfo) => {
  await signUp(page, testInfo.project.name, "Rod Měřičů");
  // Scoped to the app: PixiJS adds a deliberately tiny accessibility hook to <body> on touch devices.
  const buttons = page.locator("#root").getByRole("button");
  await expect(buttons.first()).toBeVisible();
  for (const height of await buttons.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))) {
    expect(height).toBeGreaterThanOrEqual(44);
  }
});

test("builds a mill on a free city plot", async ({ page }, testInfo) => {
  await signUp(page, testInfo.project.name, "Rod Stavitelů");
  await page.getByRole("button", { name: new RegExp(t("plot.city")) }).first().click();
  await page.getByRole("button", { name: `${t("panel.build")}: ${t("building.mill")}` }).click();
  await expect(page.getByText(new RegExp(t("status.constructing")))).toBeVisible();
});

test("two houses trade on the market and the seller sees it live", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "one trading run is enough");
  const seller = await (await browser.newContext()).newPage();
  const buyer = await (await browser.newContext()).newPage();
  await signUp(seller, testInfo.project.name, "Rod Prodejců");
  await signUp(buyer, testInfo.project.name, "Rod Kupců");

  // The seller offers 50 wood for 2 silver each.
  await seller.getByRole("tab", { name: t("tab.market") }).click();
  await seller.getByLabel(t("market.resource")).selectOption("wood");
  await seller.getByRole("button", { name: t("market.sell"), exact: true }).click();
  await seller.getByLabel(t("market.quantity")).fill("50");
  await seller.getByLabel(t("market.price")).fill("2");
  await seller.getByRole("button", { name: t("market.submit.sell") }).click();
  await expect(seller.getByText(t("market.placed"))).toBeVisible();

  // The buyer sees the offer and buys 30.
  await buyer.getByRole("tab", { name: t("tab.market") }).click();
  await buyer.getByLabel(t("market.resource")).selectOption("wood");
  await expect(buyer.getByText(t("market.level", { quantity: "50", price: 2 }))).toBeVisible();
  await buyer.getByLabel(t("market.quantity")).fill("30");
  await buyer.getByLabel(t("market.price")).fill("2");
  await buyer.getByRole("button", { name: t("market.submit.buy") }).click();
  await expect(buyer.getByText(t("market.filled", { filled: 30 }))).toBeVisible();

  // Without reloading, the seller's book shows the rest and the silver arrived.
  await expect(seller.getByText(t("market.level", { quantity: "20", price: 2 }))).toBeVisible();
  await expect(seller.getByLabel("Rod Prodejců").getByText(/^160$/)).toBeVisible();
});
