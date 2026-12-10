import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, CircleDashed, Mail, Save, ScrollText, Send, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { PageHeader, Spinner, Switch, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { api, ApiError } from "@/lib/api";
import { fmtDateTime } from "@/lib/time";

interface SysSettings { settings: Record<string, unknown>; integrations: Record<string, boolean> }
const NOTIF_TYPES: [string, string][] = [
  ["BOOKING_REQUESTED", "Eingangsbestätigung an Antragsteller"], ["BOOKING_REQUEST_RECEIVED_ADMIN", "Neue Anfrage an Studio-Team"], ["OFFER_CREATED", "Angebot erstellt"],
  ["BOOKING_CONFIRMED", "Buchungsbestätigung"], ["BOOKING_REJECTED", "Ablehnung"], ["BOOKING_RESCHEDULED", "Terminänderung"], ["RESCHEDULE_REQUESTED_ADMIN", "Terminänderungsantrag an Studio-Team"],
  ["BOOKING_CANCELLED", "Stornierung"], ["BOOKING_REMINDER", "Erinnerung vor dem Termin"], ["STATUS_CHANGED", "Sonstige Statusänderungen"],
];
const INTEGRATIONS: [string, string, string][] = [
  ["entraIdSso", "Microsoft Entra ID (SSO)", "ENTRA_TENANT_ID, ENTRA_CLIENT_ID, ENTRA_CLIENT_SECRET, ENTRA_REDIRECT_URI"],
  ["graph", "Microsoft Graph", "App-Registrierung mit Client-Secret oder Zertifikat"],
  ["outlookCalendar", "Outlook-Kalender (Ressourcenpostfach)", "GRAPH_CALENDAR_MAILBOX + Calendars.ReadWrite"],
  ["teams", "Microsoft Teams (Kanal-Benachrichtigung)", "TEAMS_WEBHOOK_URL"],
  ["sharepoint", "SharePoint-Site", "SHAREPOINT_SITE_ID"],
  ["sharepointEmbedding", "Einbettung in SharePoint", "FRAME_ANCESTORS"],
];

export default function SystemPage() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["system-settings"], queryFn: () => api.get<SysSettings>("/system/settings") });
  const [disabled, setDisabled] = useState<string[]>([]);
  const [retention, setRetention] = useState("24");
  const [announcement, setAnnouncement] = useState("");
  useEffect(() => {
    if (!data) return;
    setDisabled((data.settings["notifications.email.disabledTypes"] as string[]) ?? []);
    setRetention(String(data.settings["privacy.retentionMonths"] ?? 24));
    setAnnouncement(String(data.settings["platform.announcement"] ?? ""));
  }, [data]);
  const save = useMutation({
    mutationFn: () => api.put("/system/settings", { "notifications.email.disabledTypes": disabled, "privacy.retentionMonths": Number(retention), "platform.announcement": announcement }),
    onSuccess: () => { toast.success("Systemeinstellungen gespeichert"); qc.invalidateQueries({ queryKey: ["system-settings"] }); },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Fehler"),
  });
  const testMail = useMutation({
    mutationFn: () => api.post<{ to: string }>("/system/test-mail"),
    onSuccess: (r) => toast.success(`Test-E-Mail an ${r.to} gesendet`),
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Fehler"),
  });
  if (!data) return <Spinner />;
  return (
    <div>
      <PageHeader eyebrow="System" title="Systemeinstellungen" description="Benachrichtigungen, Datenschutz, Integrationen und Audit-Log." />
      <Tabs defaultValue="settings">
        <TabsList className="mb-5">
          <TabsTrigger value="settings">Einstellungen</TabsTrigger>
          <TabsTrigger value="integrations">Integrationen</TabsTrigger>
          <TabsTrigger value="mail">E-Mail-Versand</TabsTrigger>
          <TabsTrigger value="audit">Audit-Log</TabsTrigger>
        </TabsList>
        <TabsContent value="settings">
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader><CardTitle className="flex items-center gap-2"><Mail className="size-4 text-accent" /> E-Mail-Benachrichtigungen</CardTitle><CardDescription>In-App-Benachrichtigungen bleiben immer aktiv.</CardDescription></CardHeader>
              <CardContent className="space-y-2.5">
                {NOTIF_TYPES.map(([k, l]) => (
                  <div key={k} className="flex items-center justify-between gap-3">
                    <label htmlFor={`n-${k}`} className="text-sm">{l}</label>
                    <Switch id={`n-${k}`} checked={!disabled.includes(k)} onCheckedChange={(c) => setDisabled(c ? disabled.filter((d) => d !== k) : [...disabled, k])} />
                  </div>
                ))}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle className="flex items-center gap-2"><ShieldCheck className="size-4 text-accent" /> Datenschutz</CardTitle><CardDescription>Datenminimierung und Aufbewahrung</CardDescription></CardHeader>
              <CardContent className="space-y-4">
                <Field id="s-ret" label="Aufbewahrungsdauer abgeschlossener Buchungen (Monate)" required hint="Dokumentierte Richtlinie – automatisierte Löschung ist für eine spätere Ausbaustufe vorgesehen.">
                  <Input type="number" min={1} max={120} value={retention} onChange={(e) => setRetention(e.target.value)} />
                </Field>
                <Field id="s-ann" label="Plattform-Hinweis"><Input value={announcement} onChange={(e) => setAnnouncement(e.target.value)} maxLength={500} /></Field>
                <ul className="list-disc space-y-1 pl-5 text-xs text-muted">
                  <li>Fremde Buchungen werden im Kalender nur als „Belegt“ angezeigt.</li>
                  <li>Audit-Log speichert Aktionen ohne Inhaltsdaten.</li>
                  <li>Benutzer können ihre Daten über das Benutzermenü exportieren.</li>
                </ul>
              </CardContent>
            </Card>
          </div>
          <Button className="mt-6" onClick={() => save.mutate()} loading={save.isPending}><Save /> Speichern</Button>
        </TabsContent>
        <TabsContent value="integrations">
          <Card>
            <CardHeader><CardTitle>Microsoft-365-Integrationen</CardTitle><CardDescription>Konfiguration ausschließlich über Umgebungsvariablen (siehe docs/microsoft-365.md). Es sind keine Zugangsdaten hinterlegt.</CardDescription></CardHeader>
            <CardContent className="divide-y divide-silver/60">
              {INTEGRATIONS.map(([k, l, cfg]) => (
                <div key={k} className="flex items-center justify-between gap-4 py-3">
                  <div><p className="text-sm font-medium text-strong">{l}</p><p className="font-mono text-xs text-muted">{cfg}</p></div>
                  {data.integrations[k] ? <Badge tone="success"><CheckCircle2 className="size-3" /> Aktiv</Badge> : <Badge tone="neutral"><CircleDashed className="size-3" /> Nicht konfiguriert</Badge>}
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="mail"><MailTab onTest={() => testMail.mutate()} testing={testMail.isPending} /></TabsContent>
        <TabsContent value="audit"><AuditTab /></TabsContent>
      </Tabs>
    </div>
  );
}

function MailTab({ onTest, testing }: { onTest: () => void; testing: boolean }) {
  const { data } = useQuery({ queryKey: ["outbox"], queryFn: () => api.get<{ items: { id: string; type: string; recipient: string; subject: string; status: string; attempts: number; lastError: string | null; createdAt: string }[]; stats: { status: string; count: number }[] }>("/system/notifications"), refetchInterval: 15_000 });
  const tone = { SENT: "success", PENDING: "info", FAILED: "warning", SKIPPED: "neutral" } as const;
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <div><CardTitle>E-Mail-Postausgang</CardTitle><CardDescription>{data?.stats.map((s) => `${s.count} ${s.status}`).join(" · ")}</CardDescription></div>
        <Button variant="secondary" onClick={onTest} loading={testing}><Send /> Test-E-Mail an mich</Button>
      </CardHeader>
      <CardContent>
        <ul className="divide-y divide-silver/60">
          {data?.items.map((n) => (
            <li key={n.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0"><p className="truncate text-sm text-strong">{n.subject}</p><p className="text-xs text-muted">{n.recipient} · {fmtDateTime(n.createdAt)}{n.lastError && ` · ${n.lastError}`}</p></div>
              <Badge tone={tone[n.status as keyof typeof tone] ?? "neutral"}>{n.status}</Badge>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function AuditTab() {
  const [page, setPage] = useState(1);
  const { data } = useQuery({ queryKey: ["audit", page], queryFn: () => api.get<{ items: { id: string; action: string; entityType: string; entityId: string | null; ip: string | null; createdAt: string; actor: { name: string } | null }[]; total: number }>(`/system/audit-logs?page=${page}`) });
  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><ScrollText className="size-4 text-accent" /> Audit-Log</CardTitle><CardDescription>{data?.total ?? 0} Einträge</CardDescription></CardHeader>
      <CardContent className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="text-left text-xs text-muted"><tr><th className="py-2">Zeitpunkt</th><th>Akteur</th><th>Aktion</th><th>Objekt</th><th>IP</th></tr></thead>
          <tbody className="divide-y divide-silver/60">
            {data?.items.map((a) => (
              <tr key={a.id}><td className="py-2 text-xs tabular-nums">{fmtDateTime(a.createdAt)}</td><td>{a.actor?.name ?? "System"}</td><td className="font-mono text-xs">{a.action}</td><td className="font-mono text-xs text-muted">{a.entityType}{a.entityId && `:${a.entityId.slice(0, 8)}`}</td><td className="text-xs text-muted">{a.ip}</td></tr>
            ))}
          </tbody>
        </table>
        <div className="mt-3 flex gap-2">
          <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Neuer</Button>
          <Button size="sm" variant="secondary" disabled={!data || page * 50 >= data.total} onClick={() => setPage(page + 1)}>Älter</Button>
        </div>
      </CardContent>
    </Card>
  );
}
