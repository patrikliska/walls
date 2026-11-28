import { HOUSE_NAME_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@hradby/shared";
import { useState, type ReactNode } from "react";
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
  return (
    <Shell>
      <Card>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void session.join(name.trim());
          }}
        >
          <h2 className="text-lg font-semibold">{t("join.title")}</h2>
          <p className="text-sm text-text-muted">{t("join.text")}</p>
          <Field
            label={t("join.houseName")}
            name="houseName"
            required
            minLength={2}
            maxLength={HOUSE_NAME_MAX_LENGTH}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          {session.error && (
            <p role="alert" className="text-danger">
              {t(session.error)}
            </p>
          )}
          <Button type="submit" disabled={session.pending}>
            {t("join.submit")}
          </Button>
          <Button variant="secondary" onClick={() => void session.logout()}>
            {t("auth.logout")}
          </Button>
        </form>
      </Card>
    </Shell>
  );
}
