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
  await expect(page.getByText(new RegExp(t("status.constructing"))).first()).toBeVisible();
});

test("two houses trade on the market and the seller sees it live", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "one trading run is enough");
  // Two browsers load and redraw the whole game at once; slow on CI runners.
  test.slow();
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

test("lists the neighbouring city, out of the war while too few houses live there", async ({ page }, testInfo) => {
  // The war tab loads the region and the neighbour's defense; slow on CI runners.
  test.slow();
  await signUp(page, testInfo.project.name, "Rod Válečníků");
  await page.getByRole("tab", { name: t("tab.war") }).click();
  await expect(page.getByText(t("war.retinue"), { exact: true })).toBeVisible();
  // The world starts with two cities, so there is a neighbour, but nobody lives there yet (M8: settlements of too
  // few houses stay out of the war).
  await expect(page.getByText(t("war.cities"))).toBeVisible();
  await expect(page.getByText(t("war.targetOutOfWar")).first()).toBeVisible();
});

test("asks the city for a loan, pledging a plot, and withdraws the request", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "one loan run is enough");
  // The loans tab loads the house's plots and the city's requests; slow on CI runners.
  test.slow();
  await signUp(page, testInfo.project.name, "Rod Dlužníků");
  await page.getByRole("tab", { name: t("tab.loans") }).click();
  await page.getByLabel(t("loan.amount")).fill("50");
  await page.getByLabel(t("loan.repay")).fill("60");
  await page.getByLabel(t("loan.days")).fill("2");
  await page.getByRole("checkbox").first().check();
  await page.getByRole("button", { name: t("loan.ask") }).click();
  await expect(page.getByText(t("loan.asked"))).toBeVisible();
  await expect(page.getByText(t("loan.myRequest"))).toBeVisible();
  await page.getByRole("button", { name: t("loan.withdraw") }).click();
  await expect(page.getByText(t("loan.myRequest"))).toHaveCount(0);
});

test("founds a new city on the regional map and sees it in the region", async ({ page }, testInfo) => {
  // Founding loads the whole game and the region map; slow on CI runners.
  test.slow();
  const cityName = `Nové ${testInfo.project.name} ${Date.now().toString(36)}`;
  await page.goto("/");
  await page.getByRole("button", { name: t("auth.newAccount") }).click();
  await page.getByLabel(t("auth.username")).fill(`zakl_${testInfo.project.name}_${Date.now().toString(36)}`);
  await page.getByLabel(t("auth.password")).fill("heslo-pro-test");
  await page.getByRole("button", { name: t("auth.register") }).click();

  await page.getByRole("button", { name: t("join.mode.found") }).click();
  await page.getByLabel(t("join.houseName")).fill("Rod Zakladatelů");
  await page.getByLabel(t("join.cityName")).fill(cityName);
  await page.getByRole("button", { name: /^Volné místo/ }).first().click();
  await page.getByRole("button", { name: t("join.found") }).click();
  await expect(page.getByText(t("panel.myDistrict"))).toBeVisible();
  await expect(page.getByRole("banner").getByText(cityName)).toBeVisible();

  await page.getByRole("button", { name: t("view.region") }).click();
  await expect(page.getByRole("img", { name: t("region.map") })).toBeVisible();
  await expect(page.getByRole("button", { name: new RegExp(`^Město ${cityName}`) })).toBeVisible();
});

test("houses propose and vote in the council, live", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "one council run is enough");
  // Two browsers load and redraw the whole game at once; slow on CI runners.
  test.slow();
  // Earlier tests add houses to the same city, so the vote stays open; the test checks proposing and voting.
  const first = await (await browser.newContext()).newPage();
  const second = await (await browser.newContext()).newPage();
  await signUp(first, testInfo.project.name, "Rod Radních");
  await signUp(second, testInfo.project.name, "Rod Poslanců");
  // The council has its own tab (M10).
  for (const page of [first, second]) await page.getByRole("tab", { name: t("tab.council") }).click();

  await first.getByRole("button", { name: t("council.new") }).click();
  await first.getByLabel(t("council.taxPercent")).fill("20");
  await first.getByRole("button", { name: t("council.submit") }).click();

  // The other house sees the proposal live and both vote for it.
  const proposal = t("proposal.set_tax", { percent: 20 });
  await expect(second.getByText(proposal).first()).toBeVisible();
  await expect(first.getByText(proposal).first()).toBeVisible();
  // Votes count as points of influence, so the tally is read off the page: "yes" grows with each house's vote.
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const tally = new RegExp(escape(t("council.votes", { yes: 9999, no: 0 })).replace("9999", "(\\d+)"));
  const yesOn = async (page: Page) => {
    const text = await page.getByText(tally).first().textContent();
    return Number(text?.match(tally)?.[1] ?? 0);
  };
  let afterFirst = 0;
  for (const page of [first, second]) {
    const item = page.getByRole("listitem").filter({ hasText: proposal }).first();
    const yes = item.getByRole("button", { name: t("council.yes"), exact: true });
    await yes.click();
    await expect(yes).toHaveAttribute("aria-pressed", "true");
    if (page === first) {
      await expect.poll(() => yesOn(first)).toBeGreaterThan(0);
      afterFirst = await yesOn(first);
    }
  }
  // Both votes are counted, and the first house sees the second one's vote arrive live.
  await expect.poll(() => yesOn(second)).toBeGreaterThan(afterFirst);
  const total = await yesOn(second);
  await expect.poll(() => yesOn(first)).toBe(total);
});
