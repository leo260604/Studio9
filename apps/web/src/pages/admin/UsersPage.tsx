import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/input";
import { PageHeader, Spinner, Switch } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/hooks/useAuth";
import { useDebounced } from "@/hooks/useDebounced";
import { api, ApiError, qs } from "@/lib/api";
import { fmtDateTime } from "@/lib/time";
import { initials } from "@/lib/utils";

interface U { id: string; email: string; name: string; department: string | null; costCenter: string | null; isActive: boolean; authProvider: string; lastLoginAt: string | null; role: { code: string; name: string } }
interface R { id: string; code: string; name: string; description: string | null }

export default function UsersPage() {
  const qc = useQueryClient();
  const { user: me } = useAuth();
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [createOpen, setCreateOpen] = useState(false);
  const { data } = useQuery({ queryKey: ["users", dq], queryFn: () => api.get<{ users: U[]; roles: R[] }>(`/system/users${qs({ q: dq })}`) });
  const patch = useMutation({
    mutationFn: ({ id, body }: { id: string; body: object }) => api.patch(`/system/users/${id}`, body),
    onSuccess: () => { toast.success("Benutzer aktualisiert"); qc.invalidateQueries({ queryKey: ["users"] }); },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Fehler"),
  });
  return (
    <div>
      <PageHeader eyebrow="System" title="Benutzer & Rollen" description="Rollen vergeben, Zugänge aktivieren oder sperren. Änderungen beenden die aktiven Sitzungen des Benutzers." actions={<Button onClick={() => setCreateOpen(true)}><UserPlus /> Benutzer anlegen</Button>} />
      <div className="mb-4 grid gap-3 md:grid-cols-3">
        {data?.roles.map((r) => (
          <div key={r.id} className="rounded-xl border border-silver/70 bg-white p-4 shadow-card"><p className="text-sm font-semibold text-strong">{r.name}</p><p className="text-xs text-muted">{r.description}</p></div>
        ))}
      </div>
      <label className="relative mb-4 block max-w-md">
        <span className="sr-only">Benutzer suchen</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <Input className="pl-9" placeholder="Name oder E-Mail …" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      <Card className="overflow-hidden">
        {!data && <Spinner />}
        {data && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-canvas text-left text-xs uppercase tracking-wide text-muted"><tr><th className="px-4 py-3">Benutzer</th><th className="px-4 py-3">Rolle</th><th className="px-4 py-3">Anmeldung</th><th className="px-4 py-3">Letzter Login</th><th className="px-4 py-3">Aktiv</th></tr></thead>
              <tbody className="divide-y divide-silver/60">
                {data.users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <span className="grid size-9 place-items-center rounded-full bg-light text-xs font-bold text-brand">{initials(u.name)}</span>
                        <div><p className="font-medium text-strong">{u.name}</p><p className="text-xs text-muted">{u.email}{u.department && ` · ${u.department}`}</p></div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <label className="sr-only" htmlFor={`role-${u.id}`}>Rolle von {u.name}</label>
                      <Select id={`role-${u.id}`} className="h-9 w-52" value={u.role.code} disabled={u.id === me?.id} onChange={(e) => patch.mutate({ id: u.id, body: { role: e.target.value } })}>
                        {data.roles.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}
                      </Select>
                    </td>
                    <td className="px-4 py-3"><Badge tone={u.authProvider === "ENTRA_ID" ? "info" : "outline"}>{u.authProvider === "ENTRA_ID" ? "Microsoft" : "Lokal"}</Badge></td>
                    <td className="px-4 py-3 text-xs text-muted">{u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : "—"}</td>
                    <td className="px-4 py-3"><Switch checked={u.isActive} disabled={u.id === me?.id} aria-label={`${u.name} aktiv`} onCheckedChange={(c) => patch.mutate({ id: u.id, body: { isActive: c } })} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {createOpen && data && <CreateUserDialog roles={data.roles} onClose={() => setCreateOpen(false)} />}
    </div>
  );
}

function CreateUserDialog({ roles, onClose }: { roles: R[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ name: "", email: "", role: "EMPLOYEE", department: "", costCenter: "", password: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const m = useMutation({
    mutationFn: () => api.post("/system/users", { ...f, department: f.department || undefined, costCenter: f.costCenter || undefined }),
    onSuccess: () => { toast.success("Benutzer angelegt"); qc.invalidateQueries({ queryKey: ["users"] }); onClose(); },
    onError: (e) => { if (e instanceof ApiError) { setErrors(e.fieldErrors); if (!Object.keys(e.fieldErrors).length) toast.error(e.message); } },
  });
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Benutzer anlegen" description="Lokaler Zugang. Mit Microsoft Entra ID werden Benutzer beim ersten Login automatisch angelegt.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="u-name" label="Name" required error={errors.name}><Input value={f.name} onChange={set("name")} /></Field>
          <Field id="u-email" label="E-Mail" required error={errors.email}><Input type="email" value={f.email} onChange={set("email")} /></Field>
          <Field id="u-role" label="Rolle" required><Select value={f.role} onChange={set("role")}>{roles.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}</Select></Field>
          <Field id="u-dep" label="Abteilung"><Input value={f.department} onChange={set("department")} /></Field>
          <Field id="u-cc" label="Standard-Kostenstelle"><Input value={f.costCenter} onChange={set("costCenter")} /></Field>
          <Field id="u-pw" label="Initialpasswort" required error={errors.password} hint="Mind. 12 Zeichen, Buchstaben und Ziffern"><Input type="password" autoComplete="new-password" value={f.password} onChange={set("password")} /></Field>
        </div>
        <div className="mt-5 flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Abbrechen</Button><Button loading={m.isPending} onClick={() => m.mutate()}>Anlegen</Button></div>
      </DialogContent>
    </Dialog>
  );
}
