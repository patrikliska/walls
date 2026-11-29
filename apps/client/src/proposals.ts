import { RESOURCE_IDS, type ProposalAction, type ResourceId } from "@hradby/rules";
import type { CityView, WarView } from "@hradby/shared";
import { formatAmount } from "./format.ts";
import { t } from "./i18n/index.ts";

export function formatResources(amounts: Partial<Record<ResourceId, number>>): string {
  return RESOURCE_IDS.filter((r) => (amounts[r] ?? 0) > 0)
    .map((r) => `${t(`resource.${r}`)} ${formatAmount(amounts[r] ?? 0)}`)
    .join(", ");
}

/** One line saying what a proposal would do, in Czech. */
export function describeProposal(action: ProposalAction, city: CityView | null, war: WarView | null = null): string {
  const houseName = (id: string) => city?.houses.find((h) => h.id === id)?.name ?? "?";
  switch (action.type) {
    case "build_shared":
      return t("proposal.build_shared", { building: t(`building.${action.buildingType}`).toLowerCase() });
    case "upgrade_shared": {
      const b = city?.buildings.find((x) => x.id === action.buildingId);
      return t("proposal.upgrade_shared", {
        building: b ? t(`building.${b.type}`).toLowerCase() : "?",
        level: (b?.level ?? 0) + 1,
      });
    }
    case "upgrade_fortification": {
      const level =
        action.target === "walls" ? city?.fortifications.walls : city?.fortifications.gates[action.target];
      return t("proposal.upgrade_fortification", { target: t(`fort.${action.target}`), level: (level ?? 0) + 1 });
    }
    case "set_tax":
      return t("proposal.set_tax", { percent: Math.round(action.rate * 100) });
    case "grant_plot":
      return t("proposal.grant_plot", { house: houseName(action.houseId) });
    case "grant_resources":
      return t("proposal.grant_resources", { house: houseName(action.houseId), resources: formatResources(action.resources) });
    case "campaign":
      return t("proposal.campaign", {
        city: war?.cities.find((c) => c.id === action.targetCityId)?.name ?? "?",
        gate: t(`gate.${action.gate}`).toLowerCase(),
      });
    case "alliance":
    case "end_alliance":
      return t(`proposal.${action.type}`, { city: war?.cities.find((c) => c.id === action.cityId)?.name ?? "?" });
    case "accept_peace": {
      const campaign = [...(war?.incoming ?? []), ...(war?.history ?? [])].find((c) => c.id === action.campaignId);
      return t("proposal.accept_peace", { city: campaign?.attacker.name ?? "?" });
    }
    case "depose_lord":
      return t("proposal.depose_lord");
    case "exile":
      return t("proposal.exile", { house: houseName(action.houseId) });
  }
}
