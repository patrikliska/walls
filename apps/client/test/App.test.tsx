import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../src/App.tsx";
import { t } from "../src/i18n/index.ts";

afterEach(cleanup);

describe("App", () => {
  it("shows the game name from translations", () => {
    render(<App />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(t("app.title"));
  });
});
