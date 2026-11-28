import { expect, test } from "@playwright/test";
import { t } from "../src/i18n/index.ts";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: t("app.title") })).toBeVisible();
});

test("shows the top bar, the map, the district panel and the production strip", async ({ page }) => {
  await expect(page.getByText(t("city.state.peace"))).toBeVisible();
  await expect(page.getByRole("img", { name: t("city.map") }).locator("canvas")).toBeVisible();
  await expect(page.getByText(t("panel.myDistrict"))).toBeVisible();
  await expect(page.getByText(t("strip.title"))).toBeVisible();
});

test("keeps controls at least 44 px tall", async ({ page }) => {
  // Scoped to the app: PixiJS adds a deliberately tiny accessibility hook to <body> on touch devices.
  const buttons = page.locator("#root").getByRole("button");
  await expect(buttons.first()).toBeVisible();
  for (const box of await buttons.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))) {
    expect(box).toBeGreaterThanOrEqual(44);
  }
});

test("builds a mill on a free city plot", async ({ page }, testInfo) => {
  // Both projects share one server and a house builds one thing at a time, so only desktop builds.
  test.skip(testInfo.project.name !== "desktop", "building runs once");

  await page.getByRole("button", { name: new RegExp(t("plot.city")) }).first().click();
  await page.getByRole("button", { name: `${t("panel.build")}: ${t("building.mill")}` }).click();

  await expect(page.getByText(new RegExp(t("status.constructing")))).toBeVisible();
  await expect(page.getByRole("button", { name: new RegExp(t("building.mill")) })).toBeVisible();
});
