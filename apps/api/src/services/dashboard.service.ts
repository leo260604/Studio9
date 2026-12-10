import { DateTime } from "luxon";
import { prisma } from "../db/prisma.js";
import type { SessionUser } from "../auth/session.js";
import { ACTIVE_STATUSES, OPEN_STATUSES } from "../domain/statuses.js";
import { computeAvailability } from "./availability.service.js";
import { getStudio } from "./studio.service.js";

export async function employeeDashboard(user: SessionUser) {
  const studio = await getStudio();
  const now = new Date();
  const zone = studio.timezone;
  const [upcoming, openRequests, durations] = await Promise.all([
    prisma.booking.findMany({
      where: { requesterId: user.id, startsAt: { gte: now }, statusCode: { in: ACTIVE_STATUSES } },
      include: { service: true, status: true, durationOption: true },
      orderBy: { startsAt: "asc" },
      take: 4,
    }),
    prisma.booking.findMany({
      where: { requesterId: user.id, statusCode: { in: OPEN_STATUSES } },
      include: { service: true, status: true },
      orderBy: { createdAt: "desc" },
      take: 5,
    }),
    prisma.durationOption.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" } }),
  ]);
  const openCount = await prisma.booking.count({ where: { requesterId: user.id, statusCode: { in: OPEN_STATUSES } } });

  // Nächste freie Termine (2-Stunden-Slot als Referenz), berechnet aus realen Daten
  const reference = durations.find((d) => d.key === "H2") ?? durations[0];
  const today = DateTime.fromJSDate(now, { zone }).toISODate()!;
  const in3Weeks = DateTime.fromJSDate(now, { zone }).plus({ days: 21 }).toISODate()!;
  const days = reference ? await computeAvailability(studio, { from: today, to: in3Weeks, durationMinutes: reference.minutes, viewerId: user.id }) : [];
  const nextFree = days
    .filter((d) => d.freeSlotCount > 0)
    .slice(0, 5)
    .map((d) => ({ date: d.date, freeSlots: d.freeSlotCount, firstSlot: d.slots.find((s) => s.available)!.start }));

  return {
    upcoming,
    openRequests,
    openCount,
    availability: { durationLabel: reference?.label ?? "", durationOptionId: reference?.id, days: nextFree, freeDaysNext3Weeks: days.filter((d) => d.freeSlotCount > 0).length },
    studio: {
      name: studio.name,
      location: studio.location,
      description: studio.description,
      capacity: studio.capacity,
      equipment: studio.equipment,
      infoText: studio.settings.infoText,
      contactEmail: studio.settings.contactEmail,
    },
  };
}

/** Auslastung = gebuchte Minuten / buchbare Minuten (Öffnungszeiten minus Sperrzeiten) je Kalenderwoche. */
export async function utilization(weeksBack = 4, weeksAhead = 8) {
  const studio = await getStudio();
  const zone = studio.timezone;
  const startWeek = DateTime.now().setZone(zone).startOf("week").minus({ weeks: weeksBack });
  const endWeek = startWeek.plus({ weeks: weeksBack + weeksAhead });
  const [windows, bookings, blocked] = await Promise.all([
    prisma.availability.findMany({ where: { studioId: studio.id } }),
    prisma.booking.findMany({
      where: { studioId: studio.id, statusCode: { in: ["CONFIRMED", "COMPLETED", "APPROVAL_PENDING", "OFFERED", "IN_REVIEW", "REQUESTED"] }, holdsSlot: true, startsAt: { gte: startWeek.toJSDate(), lt: endWeek.toJSDate() } },
      select: { startsAt: true, endsAt: true, statusCode: true },
    }),
    prisma.blockedTime.findMany({ where: { studioId: studio.id, startsAt: { lt: endWeek.toJSDate() }, endsAt: { gt: startWeek.toJSDate() } } }),
  ]);
  const weeks = [];
  for (let w = startWeek; w < endWeek; w = w.plus({ weeks: 1 })) {
    let capacity = 0;
    for (let d = 0; d < 7; d++) {
      const day = w.plus({ days: d });
      if (day.weekday >= 6 && !studio.settings.allowWeekends) continue;
      for (const win of windows.filter((x) => x.weekday === day.weekday)) {
        const ws = day.set({ hour: Math.floor(win.startMinute / 60), minute: win.startMinute % 60 }).toMillis();
        const we = day.set({ hour: Math.floor(win.endMinute / 60), minute: win.endMinute % 60 }).toMillis();
        let mins = (we - ws) / 60_000;
        for (const b of blocked) {
          const os = Math.max(ws, b.startsAt.getTime());
          const oe = Math.min(we, b.endsAt.getTime());
          if (oe > os) mins -= (oe - os) / 60_000;
        }
        capacity += Math.max(0, mins);
      }
    }
    const wEnd = w.plus({ weeks: 1 });
    const inWeek = bookings.filter((b) => b.startsAt >= w.toJSDate() && b.startsAt < wEnd.toJSDate());
    const confirmed = inWeek.filter((b) => b.statusCode === "CONFIRMED" || b.statusCode === "COMPLETED").reduce((s, b) => s + (b.endsAt.getTime() - b.startsAt.getTime()) / 60_000, 0);
    const tentative = inWeek.filter((b) => b.statusCode !== "CONFIRMED" && b.statusCode !== "COMPLETED").reduce((s, b) => s + (b.endsAt.getTime() - b.startsAt.getTime()) / 60_000, 0);
    weeks.push({
      weekStart: w.toISODate(),
      label: `KW ${w.weekNumber}`,
      capacityMinutes: capacity,
      confirmedMinutes: confirmed,
      tentativeMinutes: tentative,
      utilization: capacity > 0 ? Math.min(1, (confirmed + tentative) / capacity) : 0,
      isCurrent: w.hasSame(DateTime.now().setZone(zone), "week"),
    });
  }
  return weeks;
}

export async function adminDashboard() {
  const now = new Date();
  const studio = await getStudio();
  const zone = studio.timezone;
  const weekEnd = DateTime.now().setZone(zone).plus({ days: 14 }).toJSDate();
  const [openRequests, openCount, confirmedCount, upcoming, pendingReschedules, util, byStatus] = await Promise.all([
    prisma.booking.findMany({
      where: { statusCode: { in: ["REQUESTED", "IN_REVIEW", "APPROVAL_PENDING"] } },
      include: { service: true, status: true },
      orderBy: { createdAt: "asc" },
      take: 8,
    }),
    prisma.booking.count({ where: { statusCode: { in: ["REQUESTED", "IN_REVIEW", "APPROVAL_PENDING"] } } }),
    prisma.booking.count({ where: { statusCode: "CONFIRMED", startsAt: { gte: now } } }),
    prisma.booking.findMany({
      where: { statusCode: "CONFIRMED", startsAt: { gte: now, lt: weekEnd } },
      include: { service: true, status: true },
      orderBy: { startsAt: "asc" },
      take: 10,
    }),
    prisma.rescheduleRequest.count({ where: { status: "PENDING" } }),
    utilization(4, 8),
    prisma.booking.groupBy({ by: ["statusCode"], _count: { _all: true } }),
  ]);
  const current = util.find((w) => w.isCurrent);
  return {
    kpis: {
      openRequests: openCount,
      confirmedUpcoming: confirmedCount,
      productionsNext14Days: upcoming.length,
      pendingReschedules,
      utilizationThisWeek: current?.utilization ?? 0,
    },
    openRequests,
    upcoming,
    utilization: util,
    byStatus: byStatus.map((s) => ({ statusCode: s.statusCode, count: s._count._all })),
  };
}
