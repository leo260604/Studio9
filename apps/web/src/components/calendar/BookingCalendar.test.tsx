import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DateTime } from "luxon";
import { BookingCalendar } from "./BookingCalendar";

function mockCalendar() {
  return vi.fn(async (url: string) => {
    const u = new URL(url, "http://localhost");
    const from = DateTime.fromISO(u.searchParams.get("from")!, { zone: "Europe/Vienna" });
    const to = DateTime.fromISO(u.searchParams.get("to")!, { zone: "Europe/Vienna" });
    const days = [];
    for (let d = from; d <= to; d = d.plus({ days: 1 })) {
      const open = d.weekday <= 5;
      const start = d.set({ hour: 10 });
      days.push({
        date: d.toISODate(), weekday: d.weekday, isOpen: open, closedReason: open ? undefined : "weekend",
        windows: open ? [{ start: d.set({ hour: 8 }).toISO(), end: d.set({ hour: 18 }).toISO() }] : [],
        slots: open ? [{ start: start.toISO(), end: start.plus({ hours: 1 }).toISO(), available: true }] : [],
        busy: [], freeSlotCount: open ? 1 : 0,
      });
    }
    return new Response(JSON.stringify({ timezone: "Europe/Vienna", durationMinutes: 60, bufferMinutes: 30, days }), { status: 200, headers: { "content-type": "application/json" } });
  });
}

function setup(onSelect = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <BookingCalendar durationOptionId="00000000-0000-0000-0000-000000000001" onSelect={onSelect} initialDate="2027-03-10" />
    </QueryClientProvider>,
  );
  return onSelect;
}

describe("BookingCalendar", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", mockCalendar());
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} }));
  });

  it("navigiert zwischen Kalenderwochen, Ansichten und springt zum aktuellen Datum", async () => {
    const user = userEvent.setup();
    setup();
    expect(await screen.findByText(/KW 10/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Nächste Woche" }));
    expect(await screen.findByText(/KW 11/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Vorherige Woche" }));
    await user.click(screen.getByRole("button", { name: "Vorherige Woche" }));
    expect(await screen.findByText(/KW 9/)).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Monat" }));
    expect(await screen.findByText("März 2027")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Tag" }));
    expect(await screen.findByText(/2027/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Heute" }));
    const now = DateTime.now().setZone("Europe/Vienna").setLocale("de-AT");
    expect(await screen.findByText(now.toFormat("cccc, d. LLLL yyyy"))).toBeInTheDocument();
    const urls = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.map((c) => String(c[0]));
    expect(urls.some((u) => u.includes("from=2027-03-08&to=2027-03-14"))).toBe(true);
    expect(urls.some((u) => u.includes("from=2027-03-15&to=2027-03-21"))).toBe(true);
  });

  it("wählt einen freien Slot per Tastatur aus", async () => {
    const user = userEvent.setup();
    const onSelect = setup();
    const slot = await screen.findByRole("button", { name: /Mittwoch, 10\. März, 10:00 bis 11:00 Uhr – frei/ });
    slot.focus();
    expect(slot).toHaveFocus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(onSelect).toHaveBeenCalledTimes(1));
    expect(onSelect.mock.calls[0][0].start).toContain("2027-03-10T10:00");
  });
});
