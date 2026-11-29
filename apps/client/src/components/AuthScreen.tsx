import { BALANCE } from "@hradby/rules";
import { HOUSE_NAME_MAX_LENGTH, PASSWORD_MIN_LENGTH, type RegionView, type SeasonView, type WorldCityView } from "@hradby/shared";
import { useEffect, useState, type ReactNode } from "react";
import { api } from "../api.ts";
import { RegionMap } from "./RegionMap.tsx";
import { t } from "../i18n/index.ts";
import type { useSession } from "../useGame.ts";
import { Button, Card, Field } from "./ui.tsx";

type Session = ReturnType<typeof useSession>;

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="flex w-full max-w-sm flex-col gap-4">
        <header className="text-center">
          <h1 className="text-3xl font-semibold">{t("app.title")}</h1>
          <p className="text-text-muted">{t("auth.tagline")}</p>
        </header>
        {children}
      </div>
    </main>
  );
}

export function AuthScreen({ session }: { session: Session }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");

  return (
    <Shell>
      <Card>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void (mode === "login" ? session.login : session.register)({ username, password });
          }}
        >
          <h2 className="text-lg font-semibold">{t(mode === "login" ? "auth.login" : "auth.register")}</h2>
          <Field
            label={t("auth.username")}
            name="username"
            autoComplete="username"
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            hint={mode === "register" ? t("auth.usernameHint") : undefined}
          />
          <Field
            label={t("auth.password")}
            name="password"
            type="password"
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            required
            minLength={mode === "register" ? PASSWORD_MIN_LENGTH : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            hint={mode === "register" ? t("auth.passwordHint", { min: PASSWORD_MIN_LENGTH }) : undefined}
          />
          {session.error && (
            <p role="alert" className="text-danger">
              {t(session.error)}
            </p>
          )}
          <Button type="submit" disabled={session.pending}>
            {t(mode === "login" ? "auth.login" : "auth.register")}
          </Button>
          <Button variant="secondary" onClick={() => setMode(mode === "login" ? "register" : "login")}>
            {t(mode === "login" ? "auth.newAccount" : "auth.haveAccount")}
          </Button>
        </form>
      </Card>
    </Shell>
  );
}

export function JoinScreen({ session }: { session: Session }) {
  const [name, setName] = useState("");
  const [mode, setMode] = useState<"join" | "found">("join");
  const [cities, setCities] = useState<WorldCityView[]>([]);
  const [cityId, setCityId] = useState("");
  const [cityName, setCityName] = useState("");
  const [site, setSite] = useState<number | null>(null);
  const [region, setRegion] = useState<RegionView | null>(null);
  const [season, setSeason] = useState<SeasonView | null>(null);
  useEffect(() => {
    api.worldCities().then(
      (list) => {
        setCities(list);
        setCityId((current) => current || (list.find((c) => c.houseCount < c.maxHouses && !c.camp)?.id ?? ""));
      },
      () => setCities([]),
    );
    api.region().then(setRegion, () => setRegion(null));
    api.season().then(setSeason, () => setSeason(null));
  }, []);
  const winner = season?.previous?.cities[0];

  return (
    <Shell>
      <Card>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (mode === "join") void session.join(name.trim(), cityId || undefined);
            else if (site !== null) void session.found(name.trim(), cityName.trim(), site);
          }}
        >
          <h2 className="text-lg font-semibold">{t("join.title")}</h2>
          {winner && season?.previous && (
            <p className="text-sm font-medium text-shared">{t("season.previous", { world: season.previous.name, city: winner.name })}</p>
          )}
          <div className="grid grid-cols-2 gap-1" role="group">
            {(["join", "found"] as const).map((m) => (
              <Button key={m} variant={mode === m ? "primary" : "secondary"} aria-pressed={mode === m} className="px-2 text-sm" onClick={() => setMode(m)}>
                {t(`join.mode.${m}`)}
              </Button>
            ))}
          </div>
          <p className="text-sm text-text-muted">{t(mode === "join" ? "join.text" : "join.foundText")}</p>
          <Field
            label={t("join.houseName")}
            name="houseName"
            required
            minLength={2}
            maxLength={HOUSE_NAME_MAX_LENGTH}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          {mode === "join" && cities.length > 1 && (
            <label className="flex flex-col gap-1">
              <span className="text-sm font-medium">{t("join.city")}</span>
              <select
                className="min-h-control rounded-md border-[1.5px] border-border bg-paper px-3"
                value={cityId}
                onChange={(e) => setCityId(e.target.value)}
              >
                {cities.map((c) => (
                  <option key={c.id} value={c.id} disabled={c.houseCount >= c.maxHouses}>
                    {t(c.camp ? "join.campOption" : "join.cityOption", { city: c.name, count: c.houseCount, max: c.maxHouses })}
                  </option>
                ))}
              </select>
            </label>
          )}
          {mode === "found" && (
            <>
              <Field
                label={t("join.cityName")}
                name="cityName"
                required
                minLength={BALANCE.world.cityNameMinLength}
                maxLength={BALANCE.world.cityNameMaxLength}
                value={cityName}
                onChange={(e) => setCityName(e.target.value)}
              />
              <div className="flex flex-col gap-1">
                <span className="text-sm font-medium">{t("join.site")}</span>
                {region && (
                  <div className="aspect-square w-full">
                    <RegionMap region={region} selectedSite={site} onSelectSite={setSite} />
                  </div>
                )}
                <span className="text-xs text-text-muted">
                  {site === null ? t("join.pickSite") : t("join.siteChosen", { site: site + 1 })}
                </span>
              </div>
            </>
          )}
          {session.error && (
            <p role="alert" className="text-danger">
              {t(session.error)}
            </p>
          )}
          <Button type="submit" disabled={session.pending || (mode === "found" && site === null)}>
            {t(mode === "join" ? "join.submit" : "join.found")}
          </Button>
          <Button variant="secondary" onClick={() => void session.logout()}>
            {t("auth.logout")}
          </Button>
        </form>
      </Card>
    </Shell>
  );
}
