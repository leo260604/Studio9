import { DateTime } from "luxon";
import type { z } from "zod";
import type { Tx } from "../db/prisma.js";
import { Prisma, prisma } from "../db/prisma.js";
import type { SessionUser } from "../auth/session.js";
import { audit } from "../lib/audit.js";
import { badRequest, conflict, forbidden, notFound, unprocessable } from "../lib/errors.js";
import { hasPermission, PERMISSIONS } from "../domain/roles.js";
import { resolvePackage } from "../domain/packages.js";
import {
  ACTIVE_STATUSES,
  allowedTargets,
  canTransition,
  EDITABLE_BY_REQUESTER,
  OPEN_STATUSES,
  STATUS,
  statusLabel,
  type Actor,
  type StatusCode,
} from "../domain/statuses.js";
import type {
  createOfferSchema,
  CreateBookingInput,
  listQuerySchema,
  respondOfferSchema,
  UpdateBookingInput,
} from "../domain/schemas.js";
import { emitAfterCommit } from "../integrations/index.js";
import { assertSlotBookable } from "./availability.service.js";
import { notifyBooking } from "./notification.service.js";
import { getStudio, type StudioWithSettings } from "./studio.service.js";

const TX_OPTIONS = { timeout: 15_000, maxWait: 15_000 } as const;

export const isAdmin = (u: SessionUser) => hasPermission(u.role, PERMISSIONS.BOOKING_MANAGE_ALL);

const bookingInclude = {
  service: true,
  durationOption: true,
  status: true,
  packageRule: true,
} satisfies Prisma.BookingInclude;

/** Erkennt eine Verletzung des Exclusion-Constraints (SQLSTATE 23P01) – unabhängig davon, wie der Treiber sie meldet. */
export function isOverlapViolation(err: unknown): boolean {
  const seen = new Set<unknown>();
  const visit = (e: unknown): boolean => {
    if (!e || typeof e !== "object" || seen.has(e)) return false;
    seen.add(e);
    const o = e as Record<string, unknown>;
    const text = `${String(o.message ?? "")} ${String(o.code ?? "")} ${JSON.stringify(o.meta ?? {})}`;
    if (text.includes("bookings_no_overlap") || text.includes("23P01")) return true;
    return visit(o.cause) || visit(o.meta) || visit(o.originalError);
  };
  return visit(err);
}

async function lockStudio(tx: Tx, studioId: string) {
  // Serialisiert Buchungsschreibvorgänge pro Studio (transaktionsgebundener Advisory-Lock).
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${studioId}))`;
}

/** Gibt Slots abgelaufener, unbearbeiteter Anfragen frei (Reservierungsregel). */
export async function releaseExpiredHolds(db: Tx | typeof prisma, studioId?: string, now = new Date()) {
  const expired = await db.booking.findMany({
    where: { statusCode: STATUS.REQUESTED, holdsSlot: true, holdExpiresAt: { lte: now }, ...(studioId ? { studioId } : {}) },
    select: { id: true },
  });
  if (expired.length === 0) return 0;
  await db.booking.updateMany({ where: { id: { in: expired.map((b) => b.id) } }, data: { holdsSlot: false } });
  await db.bookingHistory.createMany({
    data: expired.map((b) => ({ bookingId: b.id, action: "HOLD_EXPIRED" as const, comment: "Reservierungsfrist abgelaufen – Zeitslot freigegeben." })),
  });
  return expired.length;
}

async function nextBookingNumber(tx: Tx, startsAt: Date) {
  const rows = await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('booking_number_seq') AS n`;
  const year = DateTime.fromJSDate(startsAt).year;
  return `S9-${year}-${String(rows[0].n).padStart(6, "0")}`;
}

async function loadCatalog(tx: Tx, serviceId: string, durationOptionId: string) {
  // Innerhalb einer Transaktion sequenziell (eine Verbindung, keine parallelen Queries)
  const service = await tx.bookingService.findUnique({ where: { id: serviceId } });
  const duration = await tx.durationOption.findUnique({ where: { id: durationOptionId } });
  const rules = await tx.packageRule.findMany({ where: { isActive: true } });
  if (!service || !service.isActive) throw unprocessable("Der gewählte Service ist nicht verfügbar.", "INVALID_SERVICE");
  if (!duration || !duration.isActive) throw unprocessable("Die gewählte Dauer ist nicht verfügbar.", "INVALID_DURATION");
  const pkg = resolvePackage(rules, { serviceId: service.id, category: service.category, durationOptionId: duration.id });
  return { service, duration, pkg };
}

function rethrowOverlap(err: unknown): never {
  if (isOverlapViolation(err)) throw conflict("Dieser Zeitraum wurde soeben vergeben. Bitte wähle einen anderen Termin.", "SLOT_TAKEN");
  throw err;
}

// ─────────────────────────────── Anlegen ───────────────────────────────

export async function createBooking(user: SessionUser, input: CreateBookingInput, meta: { ip?: string } = {}) {
  const studio = await getStudio();
  const startsAt = new Date(input.startsAt);
  try {
    const booking = await prisma.$transaction(async (tx) => {
      await lockStudio(tx, studio.id);
      await releaseExpiredHolds(tx, studio.id);
      const { service, duration, pkg } = await loadCatalog(tx, input.serviceId, input.durationOptionId);
      const { end } = await assertSlotBookable(tx, studio, startsAt, duration.minutes);
      const holdHours = studio.settings.requestHoldHours;
      const created = await tx.booking.create({
        data: {
          bookingNumber: await nextBookingNumber(tx, startsAt),
          studioId: studio.id,
          serviceId: service.id,
          durationOptionId: duration.id,
          packageRuleId: pkg?.id ?? null,
          packageName: pkg?.name ?? null,
          statusCode: STATUS.REQUESTED,
          requesterId: user.id,
          requesterName: input.requesterName,
          requesterEmail: input.requesterEmail,
          title: input.title,
          description: input.description,
          costCenter: input.costCenter,
          speakerCount: input.speakerCount,
          technicalRequirements: input.technicalRequirements,
          microphones: input.microphones,
          additionalSupport: input.additionalSupport,
          specialRequests: input.specialRequests,
          startsAt,
          endsAt: end,
          bufferMinutes: studio.settings.bufferMinutes,
          blockedUntil: new Date(end.getTime() + studio.settings.bufferMinutes * 60_000),
          holdsSlot: holdHours > 0,
          holdExpiresAt: holdHours > 0 ? new Date(Date.now() + holdHours * 3600_000) : null,
        },
        include: bookingInclude,
      });
      await tx.bookingHistory.create({
        data: { bookingId: created.id, action: "CREATED", toStatus: STATUS.REQUESTED, actorId: user.id, comment: "Buchungsanfrage gesendet." },
      });
      await notifyBooking(tx, "BOOKING_REQUESTED", created);
      await notifyBooking(tx, "BOOKING_REQUEST_RECEIVED_ADMIN", created);
      await audit({ actorId: user.id, action: "booking.create", entityType: "booking", entityId: created.id, ip: meta.ip }, tx);
      return created;
    }, TX_OPTIONS);
    emitAfterCommit("booking.requested", booking.id);
    return booking;
  } catch (err) {
    rethrowOverlap(err);
  }
}

// ─────────────────────────────── Lesen ───────────────────────────────

async function loadOwned(tx: Tx | typeof prisma, user: SessionUser, id: string) {
  const booking = await tx.booking.findUnique({ where: { id }, include: bookingInclude });
  if (!booking) throw notFound("Buchung nicht gefunden.");
  if (!isAdmin(user) && booking.requesterId !== user.id) throw notFound("Buchung nicht gefunden.");
  return booking;
}

export async function getBookingDetail(user: SessionUser, id: string) {
  const admin = isAdmin(user);
  const booking = await prisma.booking.findUnique({
    where: { id },
    include: {
      ...bookingInclude,
      history: { orderBy: { createdAt: "asc" }, include: { actor: { select: { name: true } } } },
      offers: { orderBy: { number: "desc" } },
      rescheduleRequests: { orderBy: { createdAt: "desc" } },
      notes: admin ? { orderBy: { createdAt: "desc" }, include: { author: { select: { name: true } } } } : false,
    },
  });
  if (!booking || (!admin && booking.requesterId !== user.id)) throw notFound("Buchung nicht gefunden.");
  const own = booking.requesterId === user.id;
  const actor: Actor = admin ? "admin" : "requester";
  const active = ACTIVE_STATUSES.includes(booking.statusCode as StatusCode);
  const pendingReschedule = booking.rescheduleRequests.find((r) => r.status === "PENDING");
  return {
    ...booking,
    history: booking.history.map((h) => ({ ...h, actorName: h.actor?.name ?? "System", actor: undefined })),
    allowedTransitions: admin ? allowedTargets(booking.statusCode, "admin").filter((t) => t !== STATUS.OFFERED) : [],
    permissions: {
      canEdit: admin ? !booking.status.isTerminal : own && EDITABLE_BY_REQUESTER.includes(booking.statusCode as StatusCode),
      canCancel: canTransition(booking.statusCode, STATUS.CANCELLED, actor) && (admin || own),
      canRequestReschedule: own && ["OFFERED", "APPROVAL_PENDING", "CONFIRMED"].includes(booking.statusCode) && !pendingReschedule && booking.startsAt > new Date(),
      canRespondOffer: own && booking.statusCode === STATUS.OFFERED,
      canManage: admin,
      isActive: active,
    },
  };
}

type ListQuery = z.infer<typeof listQuerySchema>;

export async function listBookings(user: SessionUser, query: ListQuery, opts: { all?: boolean } = {}) {
  if (opts.all && !isAdmin(user)) throw forbidden();
  const now = new Date();
  const where: Prisma.BookingWhereInput = opts.all ? {} : { requesterId: user.id };
  const and: Prisma.BookingWhereInput[] = [];
  switch (query.scope) {
    case "upcoming":
      and.push({ startsAt: { gte: now }, statusCode: { in: ["CONFIRMED", "APPROVAL_PENDING", "OFFERED", "IN_REVIEW", "REQUESTED"] } });
      break;
    case "past":
      and.push({ endsAt: { lt: now }, statusCode: { in: ["CONFIRMED", "COMPLETED"] } });
      break;
    case "open":
      and.push({ statusCode: { in: OPEN_STATUSES } });
      break;
    case "cancelled":
      and.push({ statusCode: { in: ["CANCELLED", "REJECTED"] } });
      break;
  }
  if (query.status) and.push({ statusCode: { in: query.status.split(",") } });
  if (query.serviceId) and.push({ serviceId: query.serviceId });
  if (query.from) and.push({ startsAt: { gte: DateTime.fromISO(query.from, { zone: "Europe/Vienna" }).startOf("day").toJSDate() } });
  if (query.to) and.push({ startsAt: { lt: DateTime.fromISO(query.to, { zone: "Europe/Vienna" }).plus({ days: 1 }).startOf("day").toJSDate() } });
  if (query.q) {
    const q = query.q;
    and.push({
      OR: [
        { title: { contains: q, mode: "insensitive" } },
        { bookingNumber: { contains: q, mode: "insensitive" } },
        { costCenter: { contains: q, mode: "insensitive" } },
        ...(opts.all ? [{ requesterName: { contains: q, mode: "insensitive" as const } }, { requesterEmail: { contains: q, mode: "insensitive" as const } }] : []),
      ],
    });
  }
  const fullWhere = { ...where, AND: and };
  const orderBy: Prisma.BookingOrderByWithRelationInput = query.scope === "past" || query.scope === "cancelled" ? { startsAt: "desc" } : { startsAt: "asc" };
  const [items, total] = await Promise.all([
    prisma.booking.findMany({
      where: fullWhere,
      include: { service: true, durationOption: true, status: true, rescheduleRequests: { where: { status: "PENDING" }, select: { id: true } } },
      orderBy,
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
    prisma.booking.count({ where: fullWhere }),
  ]);
  return {
    items: items.map(({ rescheduleRequests, ...b }) => ({ ...b, hasPendingReschedule: rescheduleRequests.length > 0 })),
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

// ─────────────────────────────── Bearbeiten ───────────────────────────────

export async function updateBooking(user: SessionUser, id: string, input: UpdateBookingInput, meta: { ip?: string } = {}) {
  const admin = isAdmin(user);
  const studio = await getStudio();
  let timeChanged = false;
  try {
    const result = await prisma.$transaction(async (tx) => {
      await lockStudio(tx, studio.id);
      const current = await loadOwned(tx, user, id);
      if (current.version !== input.version) throw conflict("Die Buchung wurde zwischenzeitlich geändert. Bitte lade die Seite neu.", "VERSION_CONFLICT");
      if (current.status.isTerminal) throw unprocessable("Abgeschlossene, abgelehnte oder stornierte Buchungen können nicht bearbeitet werden.", "NOT_EDITABLE");
      if (!admin && !EDITABLE_BY_REQUESTER.includes(current.statusCode as StatusCode))
        throw unprocessable("Diese Buchung kann nicht mehr direkt bearbeitet werden. Bitte beantrage eine Terminänderung.", "NOT_EDITABLE");

      const serviceId = input.serviceId ?? current.serviceId;
      const durationOptionId = input.durationOptionId ?? current.durationOptionId;
      const startsAt = input.startsAt ? new Date(input.startsAt) : current.startsAt;
      const { service, duration, pkg } = await loadCatalog(tx, serviceId, durationOptionId);
      const newEnd = new Date(startsAt.getTime() + duration.minutes * 60_000);
      timeChanged = startsAt.getTime() !== current.startsAt.getTime() || newEnd.getTime() !== current.endsAt.getTime();
      if (timeChanged) await assertSlotBookable(tx, studio, startsAt, duration.minutes, { excludeBookingId: id, privileged: admin });

      const data: Prisma.BookingUncheckedUpdateInput = {
        serviceId: service.id,
        durationOptionId: duration.id,
        packageRuleId: pkg?.id ?? null,
        packageName: pkg?.name ?? null,
        startsAt,
        endsAt: newEnd,
        blockedUntil: new Date(newEnd.getTime() + current.bufferMinutes * 60_000),
        version: { increment: 1 },
      };
      const fields = ["requesterName", "requesterEmail", "title", "description", "costCenter", "speakerCount", "technicalRequirements", "microphones", "additionalSupport", "specialRequests"] as const;
      const changes: Record<string, { from: unknown; to: unknown }> = {};
      for (const f of fields) {
        if (f in input && input[f] !== (current as Record<string, unknown>)[f]) {
          (data as Record<string, unknown>)[f] = input[f] ?? null;
          changes[f] = { from: (current as Record<string, unknown>)[f], to: input[f] ?? null };
        }
      }
      if (timeChanged) changes.termin = { from: current.startsAt.toISOString(), to: startsAt.toISOString() };
      if (serviceId !== current.serviceId) changes.service = { from: current.service.name, to: service.name };
      if (durationOptionId !== current.durationOptionId) changes.dauer = { from: current.durationOption.label, to: duration.label };

      // Eine bearbeitete Anfrage, deren Reservierung abgelaufen war, versucht den Slot erneut zu belegen.
      if (timeChanged && current.statusCode === STATUS.REQUESTED && studio.settings.requestHoldHours > 0) {
        data.holdsSlot = true;
        data.holdExpiresAt = new Date(Date.now() + studio.settings.requestHoldHours * 3600_000);
      }
      const updated = await tx.booking.update({ where: { id }, data, include: bookingInclude });
      await tx.bookingHistory.create({
        data: { bookingId: id, action: timeChanged ? "RESCHEDULED" : "UPDATED", actorId: user.id, changes: changes as object, comment: timeChanged ? "Termin geändert." : "Angaben aktualisiert." },
      });
      if (timeChanged) await notifyBooking(tx, "BOOKING_RESCHEDULED", updated, { audience: admin && updated.requesterId !== user.id ? "requester" : "admins" });
      await audit({ actorId: user.id, action: "booking.update", entityType: "booking", entityId: id, ip: meta.ip, metadata: { fields: Object.keys(changes) } }, tx);
      return updated;
    }, TX_OPTIONS);
    if (timeChanged) emitAfterCommit("booking.rescheduled", id);
    return result;
  } catch (err) {
    rethrowOverlap(err);
  }
}

// ─────────────────────────────── Status ───────────────────────────────

const NOTIFY_ON_STATUS: Partial<Record<StatusCode, Parameters<typeof notifyBooking>[1]>> = {
  CONFIRMED: "BOOKING_CONFIRMED",
  REJECTED: "BOOKING_REJECTED",
  CANCELLED: "BOOKING_CANCELLED",
  IN_REVIEW: "STATUS_CHANGED",
  APPROVAL_PENDING: "STATUS_CHANGED",
  COMPLETED: "STATUS_CHANGED",
};

async function ensureSlotHeld(tx: Tx, studio: StudioWithSettings, booking: { id: string; startsAt: Date; endsAt: Date; holdsSlot: boolean; holdExpiresAt: Date | null }) {
  const stillHeld = booking.holdsSlot && (!booking.holdExpiresAt || booking.holdExpiresAt > new Date());
  if (!stillHeld) {
    // Slot war freigegeben (z. B. Reservierung abgelaufen) → erneut prüfen und belegen
    await assertSlotBookable(tx, studio, booking.startsAt, (booking.endsAt.getTime() - booking.startsAt.getTime()) / 60_000, {
      excludeBookingId: booking.id,
      privileged: true,
      now: new Date(Math.min(Date.now(), booking.startsAt.getTime())),
    });
  }
  return { holdsSlot: true, holdExpiresAt: null };
}

export async function changeStatus(
  user: SessionUser,
  id: string,
  to: StatusCode,
  opts: { comment?: string; ip?: string; systemTransition?: boolean } = {},
) {
  const admin = isAdmin(user);
  const studio = await getStudio();
  try {
    const result = await prisma.$transaction(async (tx) => {
      await lockStudio(tx, studio.id);
      const current = await loadOwned(tx, user, id);
      const actor: Actor = admin ? "admin" : "requester";
      if (!admin && current.requesterId !== user.id) throw forbidden();
      if (!opts.systemTransition && !canTransition(current.statusCode, to, actor)) {
        throw unprocessable(`Statuswechsel von „${statusLabel(current.statusCode)}“ zu „${statusLabel(to)}“ ist nicht erlaubt.`, "INVALID_TRANSITION");
      }
      if (to === STATUS.COMPLETED && current.startsAt > new Date()) throw unprocessable("Eine Buchung kann erst nach Produktionsbeginn abgeschlossen werden.", "NOT_STARTED");
      if (to === STATUS.CONFIRMED && current.startsAt < new Date()) throw unprocessable("Termine in der Vergangenheit können nicht mehr bestätigt werden.", "SLOT_IN_PAST");

      let slot: Prisma.BookingUncheckedUpdateInput = {};
      if (to === STATUS.CANCELLED || to === STATUS.REJECTED) slot = { holdsSlot: false, holdExpiresAt: null, cancellationReason: opts.comment ?? null };
      else if (to !== STATUS.COMPLETED && to !== STATUS.REQUESTED) slot = await ensureSlotHeld(tx, studio, current);

      const updated = await tx.booking.update({
        where: { id },
        data: { statusCode: to, version: { increment: 1 }, ...slot },
        include: bookingInclude,
      });
      await tx.bookingHistory.create({
        data: { bookingId: id, action: "STATUS_CHANGED", fromStatus: current.statusCode, toStatus: to, actorId: user.id, comment: opts.comment },
      });
      const type = NOTIFY_ON_STATUS[to];
      if (type) {
        const audience = to === STATUS.CANCELLED ? (admin && current.requesterId !== user.id ? "requester" : "both") : "requester";
        await notifyBooking(tx, type, updated, { audience, reason: opts.comment, message: opts.comment });
      }
      if (to === STATUS.CANCELLED || to === STATUS.REJECTED) {
        await tx.rescheduleRequest.updateMany({ where: { bookingId: id, status: "PENDING" }, data: { status: "WITHDRAWN" } });
        await tx.offer.updateMany({ where: { bookingId: id, status: "SENT" }, data: { status: "SUPERSEDED" } });
      }
      await audit({ actorId: user.id, action: `booking.status.${to.toLowerCase()}`, entityType: "booking", entityId: id, ip: opts.ip, metadata: { from: current.statusCode, to } }, tx);
      return updated;
    }, TX_OPTIONS);
    if (to === STATUS.CONFIRMED) emitAfterCommit("booking.confirmed", id);
    if (to === STATUS.CANCELLED) emitAfterCommit("booking.cancelled", id);
    return result;
  } catch (err) {
    rethrowOverlap(err);
  }
}

// ─────────────────────────────── Angebote ───────────────────────────────

export async function createOffer(user: SessionUser, id: string, input: z.infer<typeof createOfferSchema>, meta: { ip?: string } = {}) {
  if (!isAdmin(user)) throw forbidden();
  const studio = await getStudio();
  try {
    return await prisma.$transaction(async (tx) => {
      await lockStudio(tx, studio.id);
      const current = await loadOwned(tx, user, id);
      if (!["REQUESTED", "IN_REVIEW", "OFFERED", "APPROVAL_PENDING"].includes(current.statusCode))
        throw unprocessable("Für diese Buchung kann kein Angebot mehr erstellt werden.", "INVALID_TRANSITION");
      const slot = await ensureSlotHeld(tx, studio, current);
      await tx.offer.updateMany({ where: { bookingId: id, status: { in: ["SENT", "ACCEPTED"] } }, data: { status: "SUPERSEDED" } });
      const last = await tx.offer.findFirst({ where: { bookingId: id }, orderBy: { number: "desc" } });
      const totalCents = Math.round(input.items.reduce((s, i) => s + i.quantity * i.unitPriceCents, 0));
      const offer = await tx.offer.create({
        data: {
          bookingId: id,
          number: (last?.number ?? 0) + 1,
          items: input.items,
          totalCents,
          validUntil: input.validUntil ? new Date(input.validUntil) : null,
          notes: input.notes,
          createdById: user.id,
        },
      });
      const updated = await tx.booking.update({
        where: { id },
        data: { statusCode: STATUS.OFFERED, version: { increment: 1 }, ...slot },
        include: bookingInclude,
      });
      await tx.bookingHistory.create({
        data: { bookingId: id, action: "OFFER_CREATED", fromStatus: current.statusCode, toStatus: STATUS.OFFERED, actorId: user.id, comment: `Angebot #${offer.number} erstellt.` },
      });
      await notifyBooking(tx, "OFFER_CREATED", updated, {
        offerTotal: new Intl.NumberFormat("de-AT", { style: "currency", currency: offer.currency }).format(totalCents / 100),
        message: input.notes,
      });
      await audit({ actorId: user.id, action: "offer.create", entityType: "booking", entityId: id, ip: meta.ip, metadata: { offer: offer.number, totalCents } }, tx);
      return offer;
    }, TX_OPTIONS);
  } catch (err) {
    rethrowOverlap(err);
  }
}

export async function respondToOffer(user: SessionUser, id: string, offerId: string, input: z.infer<typeof respondOfferSchema>, meta: { ip?: string } = {}) {
  return prisma.$transaction(async (tx) => {
    const current = await tx.booking.findUnique({ where: { id }, include: bookingInclude });
    if (!current || current.requesterId !== user.id) throw notFound("Buchung nicht gefunden.");
    if (current.statusCode !== STATUS.OFFERED) throw unprocessable("Für diese Buchung liegt kein offenes Angebot vor.", "NO_OPEN_OFFER");
    const offer = await tx.offer.findFirst({ where: { id: offerId, bookingId: id, status: "SENT" } });
    if (!offer) throw notFound("Angebot nicht gefunden oder nicht mehr gültig.");
    if (offer.validUntil && offer.validUntil < new Date()) throw unprocessable("Das Angebot ist abgelaufen.", "OFFER_EXPIRED");

    if (input.accept) {
      await tx.offer.update({ where: { id: offer.id }, data: { status: "ACCEPTED", respondedAt: new Date(), confirmedCostCenter: input.costCenter } });
      const updated = await tx.booking.update({
        where: { id },
        data: { statusCode: STATUS.APPROVAL_PENDING, costCenter: input.costCenter, version: { increment: 1 } },
        include: bookingInclude,
      });
      await tx.bookingHistory.create({
        data: { bookingId: id, action: "OFFER_ACCEPTED", fromStatus: STATUS.OFFERED, toStatus: STATUS.APPROVAL_PENDING, actorId: user.id, comment: `Angebot #${offer.number} und Kostenstelle ${input.costCenter} bestätigt.` },
      });
      await notifyBooking(tx, "STATUS_CHANGED", updated, { audience: "admins", message: `Angebot #${offer.number} wurde angenommen – finale Freigabe erforderlich.` });
      await audit({ actorId: user.id, action: "offer.accept", entityType: "booking", entityId: id, ip: meta.ip }, tx);
      return updated;
    }
    await tx.offer.update({ where: { id: offer.id }, data: { status: "DECLINED", respondedAt: new Date() } });
    const updated = await tx.booking.update({ where: { id }, data: { statusCode: STATUS.IN_REVIEW, version: { increment: 1 } }, include: bookingInclude });
    await tx.bookingHistory.create({
      data: { bookingId: id, action: "OFFER_DECLINED", fromStatus: STATUS.OFFERED, toStatus: STATUS.IN_REVIEW, actorId: user.id, comment: input.reason ?? `Angebot #${offer.number} abgelehnt.` },
    });
    await notifyBooking(tx, "STATUS_CHANGED", updated, { audience: "admins", message: `Angebot #${offer.number} wurde abgelehnt. ${input.reason ?? ""}`.trim() });
    await audit({ actorId: user.id, action: "offer.decline", entityType: "booking", entityId: id, ip: meta.ip }, tx);
    return updated;
  }, TX_OPTIONS);
}

// ─────────────────────────────── Terminänderung ───────────────────────────────

export async function requestReschedule(user: SessionUser, id: string, input: { startsAt: string; reason?: string }, meta: { ip?: string } = {}) {
  const studio = await getStudio();
  return prisma.$transaction(async (tx) => {
    const current = await tx.booking.findUnique({ where: { id }, include: bookingInclude });
    if (!current || current.requesterId !== user.id) throw notFound("Buchung nicht gefunden.");
    if (!["OFFERED", "APPROVAL_PENDING", "CONFIRMED"].includes(current.statusCode))
      throw unprocessable("Für diese Buchung kann keine Terminänderung beantragt werden. Offene Anfragen kannst du direkt bearbeiten.", "INVALID_TRANSITION");
    const pending = await tx.rescheduleRequest.findFirst({ where: { bookingId: id, status: "PENDING" } });
    if (pending) throw conflict("Es gibt bereits einen offenen Antrag auf Terminänderung.", "RESCHEDULE_PENDING");
    const start = new Date(input.startsAt);
    const minutes = current.durationOption.minutes;
    const { end } = await assertSlotBookable(tx, studio, start, minutes, { excludeBookingId: id });
    const req = await tx.rescheduleRequest.create({
      data: { bookingId: id, requestedById: user.id, proposedStart: start, proposedEnd: end, reason: input.reason },
    });
    await tx.bookingHistory.create({ data: { bookingId: id, action: "RESCHEDULE_REQUESTED", actorId: user.id, comment: input.reason ?? "Terminänderung beantragt.", changes: { proposedStart: start.toISOString() } } });
    await notifyBooking(tx, "RESCHEDULE_REQUESTED_ADMIN", current, { message: input.reason });
    await audit({ actorId: user.id, action: "booking.reschedule.request", entityType: "booking", entityId: id, ip: meta.ip }, tx);
    return req;
  }, TX_OPTIONS);
}

export async function decideReschedule(user: SessionUser, id: string, requestId: string, input: { accept: boolean; note?: string }, meta: { ip?: string } = {}) {
  if (!isAdmin(user)) throw forbidden();
  const studio = await getStudio();
  try {
    const result = await prisma.$transaction(async (tx) => {
      await lockStudio(tx, studio.id);
      const req = await tx.rescheduleRequest.findFirst({ where: { id: requestId, bookingId: id, status: "PENDING" } });
      if (!req) throw notFound("Antrag nicht gefunden oder bereits entschieden.");
      const current = await tx.booking.findUniqueOrThrow({ where: { id }, include: bookingInclude });
      await tx.rescheduleRequest.update({ where: { id: requestId }, data: { status: input.accept ? "ACCEPTED" : "DECLINED", decidedById: user.id, decidedAt: new Date(), decisionNote: input.note } });
      if (!input.accept) {
        await tx.bookingHistory.create({ data: { bookingId: id, action: "RESCHEDULE_DECIDED", actorId: user.id, comment: `Terminänderung abgelehnt. ${input.note ?? ""}`.trim() } });
        await notifyBooking(tx, "STATUS_CHANGED", current, { message: `Deine beantragte Terminänderung wurde abgelehnt. ${input.note ?? ""}`.trim() });
        return { booking: current, moved: false };
      }
      const minutes = (req.proposedEnd.getTime() - req.proposedStart.getTime()) / 60_000;
      await assertSlotBookable(tx, studio, req.proposedStart, minutes, { excludeBookingId: id, privileged: true });
      const updated = await tx.booking.update({
        where: { id },
        data: {
          startsAt: req.proposedStart,
          endsAt: req.proposedEnd,
          blockedUntil: new Date(req.proposedEnd.getTime() + current.bufferMinutes * 60_000),
          reminderSentAt: null,
          version: { increment: 1 },
        },
        include: bookingInclude,
      });
      await tx.bookingHistory.create({
        data: { bookingId: id, action: "RESCHEDULED", actorId: user.id, comment: `Terminänderung angenommen. ${input.note ?? ""}`.trim(), changes: { termin: { from: current.startsAt.toISOString(), to: req.proposedStart.toISOString() } } },
      });
      await notifyBooking(tx, "BOOKING_RESCHEDULED", updated, { message: input.note });
      await audit({ actorId: user.id, action: "booking.reschedule.accept", entityType: "booking", entityId: id, ip: meta.ip }, tx);
      return { booking: updated, moved: true };
    }, TX_OPTIONS);
    if (result.moved) emitAfterCommit("booking.rescheduled", id);
    return result.booking;
  } catch (err) {
    rethrowOverlap(err);
  }
}

// ─────────────────────────────── Notizen ───────────────────────────────

export async function addNote(user: SessionUser, id: string, body: string) {
  if (!isAdmin(user)) throw forbidden();
  const exists = await prisma.booking.findUnique({ where: { id }, select: { id: true } });
  if (!exists) throw notFound("Buchung nicht gefunden.");
  const note = await prisma.bookingNote.create({ data: { bookingId: id, authorId: user.id, body }, include: { author: { select: { name: true } } } });
  await audit({ actorId: user.id, action: "booking.note.add", entityType: "booking", entityId: id });
  return note;
}

export function assertValidId(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw badRequest("Ungültige ID.");
}
