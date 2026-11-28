import { t } from "./i18n/index.ts";

export function App() {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex min-h-control items-center bg-text px-4 text-card">
        <h1 className="text-lg font-semibold">{t("app.title")}</h1>
      </header>
      <main className="flex flex-1 items-center justify-center p-4">
        <p className="text-text-muted">{t("app.tagline")}</p>
      </main>
    </div>
  );
}
