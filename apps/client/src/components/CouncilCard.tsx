import { t } from "../i18n/index.ts";

/** The current council vote. Voting arrives in M3. */
export function CouncilCard() {
  return (
    <section className="rounded-lg border border-shared/40 bg-card p-4">
      <h2 className="text-lg font-semibold text-shared">{t("council.title")}</h2>
      <p className="text-sm text-text-muted">{t("council.noVote")}</p>
    </section>
  );
}
