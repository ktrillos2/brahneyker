import { db } from "@/lib/db"
import { appointments, clientFeedback, employeeServices, services } from "@/lib/schema"
import { and, asc, desc, eq, gte, inArray, isNull, ne, or, sql } from "drizzle-orm"
import { listEmployees } from "@/lib/employees"
import { ensureAgendaSchema } from "./setup"
import {
    addDays, bogotaDate, bookingLabel, daySlots, stylistsForService, dueTasks, freeStylists, MAX_DAYS_AHEAD, normalizePhone, parseZone,
    shouldCancelUnconfirmed, startEpoch, startProblem, timeToMinutes, type Slot, type TaskKind,
} from "./reglas"

export class AgendaError extends Error {
    status: number
    constructor(message: string, status = 400) {
        super(message)
        this.status = status
    }
}

const MAX_ACTIVE_BOT_APPOINTMENTS = 3
const MAX_DAYS_PER_QUERY = 14
const MAX_FEEDBACK_COMMENT = 2000

type Appointment = typeof appointments.$inferSelect

// What the WhatsApp bot sees of an appointment.
export function publicAppointment(a: Appointment) {
    return {
        id: a.id,
        fecha: a.date,
        hora: a.time,
        duracion: a.duration || 60,
        // The notes (details) are internal and never reported as the service.
        servicio: a.serviceDetail || a.serviceType || "Cita",
        estilista: a.stylist,
        estado: a.status,
        nombre: a.clientName,
        telefono: a.clientPhone,
        confirmadaPorCliente: !!a.clientConfirmedAt,
    }
}

export async function listActiveServices() {
    await ensureAgendaSchema()
    return db.select().from(services).where(eq(services.active, true)).orderBy(asc(services.sortOrder), asc(services.name))
}

async function activeService(serviceId: string) {
    await ensureAgendaSchema()
    const service = await db.select().from(services).where(and(eq(services.id, serviceId), eq(services.active, true))).get()
    if (!service) throw new AgendaError("Ese servicio no existe o ya no se ofrece.", 404)
    return service
}

// Active employees who do every one of the services (hands and feet may be different services),
// optionally narrowed to the one the client asked for.
async function resolveStylists(serviceIds: string[], preferred?: string | null) {
    await ensureAgendaSchema()
    const [everyone, assignments, existing] = await Promise.all([
        listEmployees(true),
        db.select().from(employeeServices),
        db.select({ id: services.id }).from(services).where(eq(services.active, true)),
    ])
    // Employees hidden from the bot are never offered nor named to the client.
    const team = everyone.filter((e) => e.inBot)
    const activeIds = new Set(existing.map((r) => r.id))
    const stylists = serviceIds
        .map((id) => stylistsForService(team, assignments, id, activeIds))
        .reduce((common, next) => common.filter((s) => next.includes(s)))
    if (!stylists.length) {
        throw new AgendaError(serviceIds.length > 1
            ? "Por ahora ninguna empleada hace los dos servicios."
            : "Por ahora ninguna empleada tiene este servicio en su agenda.", 409)
    }
    if (!preferred) return stylists
    const wanted = preferred.trim().toLowerCase()
    const match = stylists.find((s) => s.toLowerCase() === wanted)
    if (match) return [match]
    const exists = team.some((e) => e.name.toLowerCase() === wanted)
    const hidden = !exists && everyone.some((e) => e.name.toLowerCase() === wanted)
    throw new AgendaError(exists
        ? `${preferred} no hace este servicio. Lo hacen: ${stylists.join(", ")}.`
        : hidden
            ? `Con ${preferred} no se agenda por WhatsApp. Este servicio lo hacen: ${stylists.join(", ")}.`
            : `No hay una empleada activa llamada ${preferred}. Este servicio lo hacen: ${stylists.join(", ")}.`, 404)
}

async function busyOn(dates: string[]) {
    if (!dates.length) return []
    return db.select({ date: appointments.date, stylist: appointments.stylist, time: appointments.time, duration: appointments.duration })
        .from(appointments)
        .where(and(inArray(appointments.date, dates), ne(appointments.status, "cancelada")))
}

// The service(s) of a booking: the main one, the zone (hands, feet or both) and, optionally, a different
// service for the feet. With two services the time is the sum of both and only employees who do both count.
async function resolveBooking(params: { serviceId: string; feetServiceId?: string | null; zone?: unknown }) {
    const zone = parseZone(params.zone)
    if (zone === undefined) throw new AgendaError("Zona no válida: usa manos, pies o ambos.")
    const service = await activeService(params.serviceId)
    const feetId = params.feetServiceId && params.feetServiceId !== service.id ? params.feetServiceId : null
    if (feetId && zone && zone !== "ambos") throw new AgendaError("Un servicio para pies distinto solo aplica con zona ambos.")
    const feetService = feetId ? await activeService(feetId) : null
    return {
        service,
        serviceIds: feetService ? [service.id, feetService.id] : [service.id],
        duration: service.durationMinutes + (feetService?.durationMinutes ?? 0),
        label: bookingLabel(service.name, feetService ? "ambos" : zone, feetService?.name),
    }
}

// Free start times for a service (or hands + feet services) from a date, grouped by day (only days with at least one free time).
export async function availability(params: {
    serviceId: string; feetServiceId?: string | null; zone?: unknown; from?: string | null; days?: number; stylist?: string | null; nowMs?: number
}) {
    const nowMs = params.nowMs ?? Date.now()
    const booking = await resolveBooking(params)
    const service = booking.service
    const stylists = await resolveStylists(booking.serviceIds, params.stylist)
    const today = bogotaDate(nowMs)
    const from = params.from && params.from > today ? params.from : today
    const lastDay = addDays(today, MAX_DAYS_AHEAD)
    const days = Math.max(1, Math.min(MAX_DAYS_PER_QUERY, Math.floor(params.days || 7)))
    const dates = Array.from({ length: days }, (_, i) => addDays(from, i)).filter((d) => d <= lastDay)
    const busy = await busyOn(dates)
    const result: { fecha: string; horas: Slot[] }[] = []
    for (const date of dates) {
        const slots = daySlots(date, booking.duration, stylists, busy.filter((b) => b.date === date), nowMs)
        if (slots.length) result.push({ fecha: date, horas: slots })
    }
    return { servicio: { id: service.id, nombre: booking.label, duracion: booking.duration }, dias: result }
}

export async function upcomingFor(rawPhone: string, nowMs = Date.now()) {
    const phone = normalizePhone(rawPhone)
    if (!phone) throw new AgendaError("Teléfono no válido.")
    await ensureAgendaSchema()
    const rows = await db.select().from(appointments)
        .where(and(eq(appointments.clientPhone, phone), gte(appointments.date, bogotaDate(nowMs)), ne(appointments.status, "cancelada")))
        .orderBy(asc(appointments.date), asc(appointments.time))
    return rows.filter((a) => startEpoch(a.date, a.time) + (a.duration || 60) * 60_000 > nowMs).map(publicAppointment)
}

// The name the salon already has for this phone (latest appointment that has one), so the bot does not ask again.
export async function knownNameFor(rawPhone: string) {
    const phone = normalizePhone(rawPhone)
    if (!phone) throw new AgendaError("Teléfono no válido.")
    await ensureAgendaSchema()
    const row = await db.select({ name: appointments.clientName }).from(appointments)
        .where(and(eq(appointments.clientPhone, phone), sql`trim(coalesce(${appointments.clientName}, '')) <> ''`))
        // The most recently saved name wins (a later booking may correct an earlier one).
        .orderBy(desc(appointments.createdAt), desc(appointments.date), desc(appointments.time))
        .limit(1).get()
    return row?.name?.trim() || null
}

export async function bookFromBot(input: {
    phone: string; name: string; serviceId: string; feetServiceId?: string | null; zone?: unknown
    date: string; time: string; stylist?: string | null; nowMs?: number
}) {
    const nowMs = input.nowMs ?? Date.now()
    const phone = normalizePhone(input.phone)
    const name = String(input.name || "").trim().slice(0, 120)
    if (!phone) throw new AgendaError("Teléfono no válido.")
    if (!name) throw new AgendaError("Falta el nombre del cliente.")
    const booking = await resolveBooking(input)
    const { service, label: serviceLabel } = booking
    const problem = startProblem(input.date, input.time, booking.duration, nowMs)
    if (problem) throw new AgendaError(problem, 409)
    const candidates = await resolveStylists(booking.serviceIds, input.stylist)
    if ((await upcomingFor(phone, nowMs)).length >= MAX_ACTIVE_BOT_APPOINTMENTS) {
        throw new AgendaError(`Ese número ya tiene ${MAX_ACTIVE_BOT_APPOINTMENTS} citas próximas.`, 409)
    }

    // The availability check and the insert run in one write transaction, so two clients cannot take the same time.
    const created = await db.transaction(async (tx) => {
        const busy = await tx.select({ stylist: appointments.stylist, time: appointments.time, duration: appointments.duration })
            .from(appointments)
            .where(and(eq(appointments.date, input.date), ne(appointments.status, "cancelada")))
        const [stylist] = freeStylists(candidates, busy, timeToMinutes(input.time), booking.duration)
        if (!stylist) throw new AgendaError("Ese horario ya no está disponible.", 409)
        const now = new Date(nowMs).toISOString()
        const [row] = await tx.insert(appointments).values({
            id: crypto.randomUUID(),
            date: input.date,
            time: input.time,
            duration: booking.duration,
            details: `Agendada por WhatsApp: ${serviceLabel}`,
            stylist,
            status: "pendiente",
            clientName: name,
            clientPhone: phone,
            serviceType: service.name,
            serviceDetail: serviceLabel,
            serviceId: service.id,
            source: "bot",
            whatsappReminders: true,
            // The bot confirms the booking in the chat itself; no confirmation template is needed.
            confirmationSentAt: now,
            createdAt: now,
        }).returning()
        return row
    })
    return publicAppointment(created)
}

async function ownAppointment(id: string, rawPhone: string) {
    const phone = normalizePhone(rawPhone)
    await ensureAgendaSchema()
    const a = await db.select().from(appointments).where(eq(appointments.id, id)).get()
    // A phone that is not the appointment's gets the same answer as a missing appointment.
    if (!a || !phone || a.clientPhone !== phone) throw new AgendaError("Cita no encontrada.", 404)
    return a
}

export async function confirmByClient(id: string, phone: string, nowMs = Date.now()) {
    const a = await ownAppointment(id, phone)
    if (a.status === "cancelada") throw new AgendaError("La cita ya estaba cancelada.", 409)
    if (startEpoch(a.date, a.time) + (a.duration || 60) * 60_000 <= nowMs) throw new AgendaError("La cita ya pasó.", 409)
    const [row] = await db.update(appointments)
        .set({ status: a.status === "completada" ? a.status : "confirmada", clientConfirmedAt: a.clientConfirmedAt || new Date(nowMs).toISOString() })
        .where(eq(appointments.id, id)).returning()
    return publicAppointment(row)
}

export async function cancelByClient(id: string, phone: string, nowMs = Date.now()) {
    const a = await ownAppointment(id, phone)
    if (a.status === "cancelada") return publicAppointment(a)
    if (startEpoch(a.date, a.time) <= nowMs) throw new AgendaError("La cita ya empezó; no se puede cancelar desde aquí.", 409)
    const [row] = await db.update(appointments).set({ status: "cancelada", cancelReason: "cliente" }).where(eq(appointments.id, id)).returning()
    return publicAppointment(row)
}

// Saves the rating and/or a comment of an appointment; a later comment is added to the earlier ones.
export async function saveFeedback(input: { appointmentId: string; phone: string; rating?: number | null; comment?: string | null }) {
    const a = await ownAppointment(input.appointmentId, input.phone)
    const rating = input.rating == null ? null : Number(input.rating)
    if (rating !== null && !(Number.isInteger(rating) && rating >= 1 && rating <= 5)) throw new AgendaError("La calificación va de 1 a 5.")
    const comment = String(input.comment ?? "").trim().slice(0, MAX_FEEDBACK_COMMENT) || null
    if (rating === null && !comment) throw new AgendaError("Falta la calificación o el comentario.")
    const now = new Date().toISOString()
    await db.insert(clientFeedback).values({
        id: crypto.randomUUID(), appointmentId: a.id, clientPhone: a.clientPhone!, clientName: a.clientName, rating, comment, createdAt: now, updatedAt: now,
    }).onConflictDoUpdate({
        target: clientFeedback.appointmentId,
        set: {
            ...(rating !== null ? { rating } : {}),
            ...(comment ? { comment: sql`CASE WHEN ${clientFeedback.comment} IS NULL OR ${clientFeedback.comment} = '' THEN ${comment} ELSE ${clientFeedback.comment} || char(10) || ${comment} END` } : {}),
            updatedAt: now,
        },
    })
    return { ok: true }
}

const SENT_COLUMN = {
    confirmacion: "confirmationSentAt",
    recordatorio_dia: "reminderDaySentAt",
    recordatorio_30: "reminder30SentAt",
    calificacion: "ratingSentAt",
} as const satisfies Record<TaskKind, keyof Appointment>

export const isTaskKind = (v: unknown): v is TaskKind => typeof v === "string" && Object.hasOwn(SENT_COLUMN, v)

// Runs the agenda clock: cancels unconfirmed appointments and claims the WhatsApp messages that are due.
// Each message is claimed (its *_sent_at set) before it is returned, so it is sent once; the caller releases it if sending fails.
// `phones` limits the work to those numbers (the bot's test mode).
export async function runDueTasks(params: { phones?: string[] | null; nowMs?: number } = {}) {
    const nowMs = params.nowMs ?? Date.now()
    await ensureAgendaSchema()
    const phones = params.phones?.map(normalizePhone).filter(Boolean) ?? null
    if (phones && !phones.length) return { tareas: [], canceladas: [] }
    const yesterday = addDays(bogotaDate(nowMs), -1)
    const tomorrow = addDays(bogotaDate(nowMs), 2)
    const rows = await db.select().from(appointments).where(and(
        eq(appointments.whatsappReminders, true),
        // Reminders and ratings only concern nearby days; a pending confirmation can be for any future date.
        or(
            and(gte(appointments.date, yesterday), sql`${appointments.date} <= ${tomorrow}`),
            and(isNull(appointments.confirmationSentAt), gte(appointments.date, bogotaDate(nowMs))),
        ),
        sql`${appointments.clientPhone} IS NOT NULL`,
        ...(phones ? [inArray(appointments.clientPhone, phones)] : []),
    ))

    const canceladas = []
    for (const a of rows) {
        if (!shouldCancelUnconfirmed(a, nowMs)) continue
        const [row] = await db.update(appointments).set({ status: "cancelada", cancelReason: "sin_confirmar" })
            .where(and(eq(appointments.id, a.id), eq(appointments.status, "pendiente"), isNull(appointments.clientConfirmedAt))).returning()
        if (row) { a.status = row.status; canceladas.push(publicAppointment(row)) }
    }

    const tareas = []
    const now = new Date(nowMs).toISOString()
    for (const a of rows) {
        for (const tipo of dueTasks(a, nowMs)) {
            const column = appointments[SENT_COLUMN[tipo]]
            const [row] = await db.update(appointments).set({ [SENT_COLUMN[tipo]]: now })
                .where(and(eq(appointments.id, a.id), isNull(column), ne(appointments.status, "cancelada"))).returning()
            if (row) tareas.push({ tipo, cita: publicAppointment(row) })
        }
    }
    return { tareas, canceladas }
}

// A message that could not be sent is released so the next run can try again (while it is still due).
export async function releaseTask(id: string, tipo: TaskKind) {
    await ensureAgendaSchema()
    await db.update(appointments).set({ [SENT_COLUMN[tipo]]: null }).where(eq(appointments.id, id))
}
