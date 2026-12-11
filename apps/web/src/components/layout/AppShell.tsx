import { useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { AnimatePresence, motion } from "framer-motion";
import {
  CalendarCog, CalendarPlus, ClipboardList, Download, LayoutDashboard, LogOut, Menu, Settings2, ShieldCheck, Users, X, Inbox,
} from "lucide-react";
import { Dialog as D } from "radix-ui";
import { Logo } from "@/brand/Logo";
import { useAuth } from "@/hooks/useAuth";
import { cn, initials } from "@/lib/utils";
import { Dropdown, DropdownContent, DropdownItem, DropdownLabel, DropdownSeparator, DropdownTrigger } from "@/components/ui/dropdown";
import { NotificationBell } from "./NotificationBell";
import { useCatalog } from "@/hooks/queries";
import { IS_DEMO } from "@/lib/api";
import { Megaphone, RotateCcw } from "lucide-react";

const ROLE_LABEL: Record<string, string> = { EMPLOYEE: "Mitarbeiter", STUDIO_ADMIN: "Studio-9-Team", SYSTEM_ADMIN: "Systemadministrator" };

function useNav() {
  const { isAdmin, isSysAdmin } = useAuth();
  const sections = [
    {
      title: "Studio",
      items: [
        { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
        { to: "/buchen", label: "Studio buchen", icon: CalendarPlus },
        { to: "/buchungen", label: "Meine Buchungen", icon: ClipboardList },
      ],
    },
  ];
  if (isAdmin)
    sections.push({
      title: "Studio-9-Team",
      items: [
        { to: "/admin", label: "Übersicht", icon: ShieldCheck, end: true },
        { to: "/admin/buchungen", label: "Buchungsverwaltung", icon: Inbox },
        { to: "/admin/kalender", label: "Kalender & Regeln", icon: CalendarCog },
      ],
    });
  if (isSysAdmin)
    sections.push({
      title: "System",
      items: [
        { to: "/admin/benutzer", label: "Benutzer & Rollen", icon: Users },
        { to: "/admin/system", label: "Systemeinstellungen", icon: Settings2 },
      ],
    });
  return sections;
}

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const sections = useNav();
  return (
    <nav aria-label="Hauptnavigation" className="flex flex-col gap-6">
      {sections.map((s) => (
        <div key={s.title}>
          <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/45">{s.title}</p>
          <ul className="flex flex-col gap-0.5">
            {s.items.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.end}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    cn(
                      "group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
                      isActive ? "bg-white/12 text-white" : "text-white/70 hover:bg-white/6 hover:text-white",
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      {isActive && <motion.span layoutId="nav-active" className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-highlight" />}
                      <item.icon className={cn("size-[18px]", isActive ? "text-highlight" : "text-white/55 group-hover:text-white/80")} aria-hidden />
                      {item.label}
                    </>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function UserMenu({ dark }: { dark?: boolean }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  if (!user) return null;
  return (
    <Dropdown>
      <DropdownTrigger
        className={cn("flex items-center gap-3 rounded-xl p-1.5 text-left transition-colors", dark ? "hover:bg-white/8" : "hover:bg-neutral-soft")}
        aria-label="Benutzermenü"
      >
        <span className="grid size-9 place-items-center rounded-full bg-gradient-to-br from-accent to-brand text-xs font-bold text-white">{initials(user.name)}</span>
        <span className={cn("hidden min-w-0 flex-col sm:flex", dark && "flex")}>
          <span className={cn("truncate text-sm font-semibold", dark ? "text-white" : "text-strong")}>{user.name}</span>
          <span className={cn("truncate text-xs", dark ? "text-white/55" : "text-muted")}>{ROLE_LABEL[user.role]}</span>
        </span>
      </DropdownTrigger>
      <DropdownContent>
        <DropdownLabel>{user.email}</DropdownLabel>
        <DropdownSeparator />
        {!IS_DEMO && (
          <DropdownItem asChild>
            <a href="/api/me/data-export" download>
              <Download /> Meine Daten exportieren
            </a>
          </DropdownItem>
        )}
        {IS_DEMO && (
          <DropdownItem
            onSelect={async () => {
              const { resetDemo } = await import("@/demo/server");
              resetDemo();
              window.location.reload();
            }}
          >
            <RotateCcw /> Demo-Daten zurücksetzen
          </DropdownItem>
        )}
        <DropdownItem
          onSelect={async () => {
            await logout();
            navigate("/login");
          }}
        >
          <LogOut /> Abmelden
        </DropdownItem>
      </DropdownContent>
    </Dropdown>
  );
}

export function AppShell() {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const catalog = useCatalog();
  return (
    <div className="min-h-dvh lg:pl-[264px]">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:shadow-pop">
        Zum Inhalt springen
      </a>
      {/* Desktop-Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[264px] flex-col bg-navy px-4 py-6 lg:flex">
        <div className="mb-9 px-3">
          <Logo />
          <p className="mt-1.5 text-xs text-white/50">Buchungsplattform · Porsche Informatik</p>
        </div>
        <NavList />
        <div className="mt-auto border-t border-white/10 pt-4">
          <UserMenu dark />
        </div>
      </aside>

      {/* Mobile Top-Bar */}
      <header className="sticky top-0 z-30 flex h-16 items-center justify-between bg-navy px-4 lg:hidden">
        <button className="rounded-lg p-2 text-white hover:bg-white/10" onClick={() => setOpen(true)} aria-label="Menü öffnen">
          <Menu className="size-5" />
        </button>
        <Logo className="h-6" />
        <NotificationBell dark />
      </header>
      <D.Root open={open} onOpenChange={setOpen}>
        <D.Portal>
          <D.Overlay className="fixed inset-0 z-40 bg-navy/50 lg:hidden" />
          <D.Content className="fixed inset-y-0 left-0 z-50 flex w-[288px] flex-col bg-navy px-4 py-5 shadow-pop focus:outline-none lg:hidden">
            <D.Title className="sr-only">Navigation</D.Title>
            <D.Description className="sr-only">Hauptmenü der Studio-9-Buchungsplattform</D.Description>
            <div className="mb-8 flex items-center justify-between px-3">
              <Logo />
              <D.Close className="rounded-lg p-1.5 text-white/70 hover:bg-white/10" aria-label="Menü schließen">
                <X className="size-5" />
              </D.Close>
            </div>
            <NavList onNavigate={() => setOpen(false)} />
            <div className="mt-auto border-t border-white/10 pt-4">
              <UserMenu dark />
            </div>
          </D.Content>
        </D.Portal>
      </D.Root>

      {/* Desktop-Topbar */}
      <div className="sticky top-0 z-20 hidden h-16 items-center justify-end gap-2 border-b border-silver/50 bg-canvas/85 px-8 backdrop-blur lg:flex">
        <NotificationBell />
      </div>

      <main id="main" className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        {catalog.data?.announcement && (
          <div role="status" className="mb-6 flex items-center gap-3 rounded-xl border border-accent/25 bg-light px-4 py-3 text-sm text-brand">
            <Megaphone className="size-4 shrink-0" aria-hidden /> {catalog.data.announcement}
          </div>
        )}
        <AnimatePresence mode="wait">
          <motion.div key={location.pathname} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
            <Outlet />
          </motion.div>
        </AnimatePresence>
      </main>
    </div>
  );
}
