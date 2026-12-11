import { useState } from "react";
import { Navigate, useLocation, useNavigate, useSearchParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { CalendarCheck2, Clapperboard, Radio } from "lucide-react";
import { Logo } from "@/brand/Logo";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Alert } from "@/components/ui/misc";
import { useAuth } from "@/hooks/useAuth";
import { api, ApiError, IS_DEMO } from "@/lib/api";

export default function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(params.get("error") === "sso" ? "Die Anmeldung mit Microsoft ist fehlgeschlagen." : null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const providers = useQuery({ queryKey: ["auth-providers"], queryFn: () => api.get<{ local: boolean; entraId: boolean }>("/auth/providers") });

  if (user) return <Navigate to={(location.state as { from?: string })?.from ?? "/"} replace />;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      await login(email, password);
      navigate((location.state as { from?: string })?.from ?? "/", { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setFieldErrors(err.fieldErrors);
      } else setError("Anmeldung fehlgeschlagen.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden overflow-hidden bg-navy p-12 text-white lg:flex lg:flex-col">
        <div className="pointer-events-none absolute -right-40 -top-40 size-[520px] rounded-full bg-accent/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-48 -left-24 size-[460px] rounded-full bg-brand/60 blur-3xl" />
        <Logo className="relative h-8" />
        <div className="relative mt-auto max-w-lg">
          <motion.h1 initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="text-4xl font-semibold leading-tight tracking-tight text-white">
            Deine Story.<br />Unser Studio.
          </motion.h1>
          <p className="mt-4 text-lg text-white/70">Videoaufnahmen, Livestreams und Townhalls – zentral planen und buchen.</p>
          <ul className="mt-10 grid gap-4 text-sm text-white/80">
            {[
              [Clapperboard, "Professionelle Produktion mit dem Studio-9-Team"],
              [CalendarCheck2, "Echtzeit-Verfügbarkeit ohne Doppelbuchungen"],
              [Radio, "Live-Formate für Teams, Stream und Events"],
            ].map(([Icon, text], i) => (
              <li key={i} className="flex items-center gap-3">
                <span className="grid size-9 place-items-center rounded-xl bg-white/10"><Icon className="size-4 text-highlight" /></span>
                {text as string}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative mt-12 text-xs text-white/40">Porsche Informatik · Studio 9</p>
      </section>

      <section className="flex items-center justify-center px-5 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <div className="inline-flex rounded-2xl bg-navy px-5 py-3"><Logo className="h-6" /></div>
          </div>
          <h2 className="text-2xl font-semibold">Willkommen zurück</h2>
          <p className="mt-1 text-sm text-muted">Melde dich an, um das Studio zu buchen.</p>

          {providers.data?.entraId && (
            <Button asChild variant="secondary" size="lg" className="mt-8 w-full">
              <a href="/api/auth/entra/login">
                <svg viewBox="0 0 21 21" className="size-4" aria-hidden><path fill="#f25022" d="M1 1h9v9H1z" /><path fill="#7fba00" d="M11 1h9v9h-9z" /><path fill="#00a4ef" d="M1 11h9v9H1z" /><path fill="#ffb900" d="M11 11h9v9h-9z" /></svg>
                Mit Microsoft anmelden
              </a>
            </Button>
          )}

          {providers.isError && (
            <Alert tone="warning" title="Server nicht erreichbar" className="mt-6">
              Die API antwortet nicht. Läuft sie (<code>npm run dev</code> im Projektordner) und ist die Datenbank gestartet? Details stehen im Terminal.
            </Alert>
          )}

          {providers.data?.local !== false && (
            <form onSubmit={submit} className="mt-8 flex flex-col gap-4" noValidate>
              {error && <Alert tone="danger">{error}</Alert>}
              <Field id="email" label="E-Mail-Adresse" required error={fieldErrors.email}>
                <Input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="vorname.nachname@…" />
              </Field>
              <Field id="password" label="Passwort" required error={fieldErrors.password}>
                <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              </Field>
              <Button type="submit" size="lg" loading={busy} className="mt-2">Anmelden</Button>
            </form>
          )}
          {(import.meta.env.DEV || IS_DEMO || import.meta.env.VITE_SHOW_DEMO_LOGINS === "true") && (
            <div className="mt-8 rounded-xl border border-dashed border-silver bg-white p-4 text-xs text-muted">
              <p className="mb-2 font-semibold text-strong">{IS_DEMO ? "Demo-Zugänge – einfach anklicken und anmelden" : "Lokale Demo-Zugänge (Passwort: Studio9-Demo!)"}</p>
              <ul className="space-y-1">
                {[["mitarbeiter@studio9.local", "Mitarbeiter"], ["studio@studio9.local", "Studio-9-Team"], ["admin@studio9.local", "Systemadmin"]].map(([m, r]) => (
                  <li key={m}>
                    <button type="button" className="text-accent hover:underline" onClick={() => { setEmail(m); setPassword("Studio9-Demo!"); }}>{m}</button> · {r}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
