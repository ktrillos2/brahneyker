"use server"

import { db } from "@/lib/db"
import { appointments, services } from "@/lib/schema"
import { eq, asc, and, ne, gte, lte } from "drizzle-orm"
import { verifySession } from "@/lib/auth"
import { revalidatePath } from "next/cache"
import { ensureAgendaSchema } from "@/lib/agenda/setup"
import { addDays, bookingLabel, isDate, normalizePhone, parseZone } from "@/lib/agenda/reglas"

// Appointments of a date range (the week shown in the agenda), never the whole history.
const MAX_RANGE_DAYS = 62

export async function getAppointments(from: string, to: string) {
    await verifySession()
    if (!isDate(from) || !isDate(to) || from > to || to > addDays(from, MAX_RANGE_DAYS)) return []
    await ensureAgendaSchema()
    return await db.select().from(appointments)
        .where(and(gte(appointments.date, from), lte(appointments.date, to)))
        .orderBy(asc(appointments.date), asc(appointments.time))
}

type CurrentAppointment = { serviceId: string | null } | undefined

// Client and service fields of the form. With a WhatsApp number the client gets the confirmation and reminders.
// Editing an appointment whose service was later deleted keeps its saved service name.
async function clientFields(data: any, current?: CurrentAppointment) {
    const rawPhone = String(data.clientPhone ?? "").trim()
    const clientPhone = rawPhone ? normalizePhone(rawPhone) : null
    if (rawPhone && !clientPhone) return { error: "El número de WhatsApp no es válido" }
    const clientName = String(data.clientName ?? "").trim().slice(0, 120) || null
    const serviceId = String(data.serviceId ?? "").trim() || null
    const service = serviceId ? await db.select().from(services).where(eq(services.id, serviceId)).get() : null
    const keepsDeletedService = !!serviceId && !service && serviceId === current?.serviceId
    if (serviceId && !service && !keepsDeletedService) return { error: "El servicio ya no existe" }
    // Hands, feet or both, saved with the service name ("Polygel - Pies"); with both, the feet can have
    // another service ("Manos: Polygel · Pies: Tradicional").
    const zone = parseZone(data.zone)
    if (zone === undefined) return { error: "Zona no válida" }
    const feetServiceId = zone === "ambos" ? String(data.feetServiceId ?? "").trim() : ""
    const feetService = feetServiceId ? await db.select().from(services).where(eq(services.id, feetServiceId)).get() : null
    if (feetServiceId && !feetService) return { error: "El servicio para pies ya no existe" }
    const serviceFields = service
        ? { serviceId: service.id, serviceType: service.name, serviceDetail: bookingLabel(service.name, zone, feetService?.name) }
        : keepsDeletedService
            ? {}
            // Removing a catalog service also clears its name, so the bot no longer reports it.
            : { serviceId: null, ...(current?.serviceId ? { serviceType: null, serviceDetail: null } : {}) }
    return { fields: { clientName, clientPhone, ...serviceFields, whatsappReminders: !!clientPhone } }
}

const timeToMinutes = (time: string) => {
    const [hours, minutes] = time.split(":").map(Number)
    return hours * 60 + minutes
}

export async function createAppointment(data: any) {
    await verifySession()

    try {
        await ensureAgendaSchema()
        const client = await clientFields(data)
        if (client.error) return { error: client.error }
        const existingAppointments = await db.select().from(appointments).where(
            and(
                eq(appointments.date, data.date),
                eq(appointments.stylist, data.stylist),
                ne(appointments.status, "cancelada")
            )
        )

        const newStart = timeToMinutes(data.time)
        const newEnd = newStart + Number(data.duration)

        const isOccupied = existingAppointments.some((a) => {
            const aptStart = timeToMinutes(a.time)
            const aptEnd = aptStart + (a.duration || 60)
            return Math.max(newStart, aptStart) < Math.min(newEnd, aptEnd)
        })

        if (isOccupied) {
            return { error: "El horario ya está ocupado" }
        }

        await db.insert(appointments).values({
            id: crypto.randomUUID(),
            date: data.date,
            time: data.time,
            duration: Number(data.duration),
            details: data.details,
            stylist: data.stylist,
            status: "pendiente",
            source: "admin",
            ...client.fields,
        })
        revalidatePath("/admin/dashboard/citas")
        return { success: true }
    } catch (error) {
        console.error("Create appointment error:", error)
        return { error: "Error al crear cita" }
    }
}

export async function updateAppointment(id: string, data: any) {
    await verifySession()

    try {
        await ensureAgendaSchema()
        const current = await db.select().from(appointments).where(eq(appointments.id, id)).get()
        if (!current) return { error: "Cita no encontrada" }
        const client = await clientFields(data, current)
        if (client.error) return { error: client.error }
        const existingAppointments = await db.select().from(appointments).where(
            and(
                eq(appointments.date, data.date),
                eq(appointments.stylist, data.stylist),
                ne(appointments.status, "cancelada")
            )
        )

        const newStart = timeToMinutes(data.time)
        const newEnd = newStart + Number(data.duration)

        const isOccupied = existingAppointments.some((a) => {
            if (a.id === id) return false
            const aptStart = timeToMinutes(a.time)
            const aptEnd = aptStart + (a.duration || 60)
            return Math.max(newStart, aptStart) < Math.min(newEnd, aptEnd)
        })

        if (isOccupied) {
            return { error: "El horario ya está ocupado" }
        }

        await db.update(appointments).set({
            date: data.date,
            time: data.time,
            duration: Number(data.duration),
            details: data.details,
            stylist: data.stylist,
            // Status update might be separate or part of this
            ...(data.status ? { status: data.status } : {}),
            ...client.fields,
            // A new date, time or number starts the WhatsApp messages over (confirmation and reminders).
            ...(current.date !== data.date || current.time !== data.time || current.clientPhone !== client.fields!.clientPhone
                ? {
                    confirmationSentAt: null, reminderDaySentAt: null, reminder30SentAt: null, ratingSentAt: null, clientConfirmedAt: null,
                    // A client confirmation was for the old time: the new one has to be confirmed again.
                    ...(current.status === "confirmada" && (!data.status || data.status === current.status) ? { status: "pendiente" } : {}),
                }
                : {}),
        }).where(eq(appointments.id, id))
        revalidatePath("/admin/dashboard/citas")
        return { success: true }
    } catch (error) {
        console.error("Update appointment error:", error)
        return { error: "Error al actualizar cita" }
    }
}

export async function updateAppointmentStatus(id: string, status: string) {
    await verifySession()
    try {
        await db.update(appointments).set({ status }).where(eq(appointments.id, id))
        revalidatePath("/admin/dashboard/citas")
        return { success: true }
    } catch (error) {
        return { error: "Error al actualizar estado" }
    }
}

export async function deleteAppointment(id: string) {
    await verifySession()

    try {
        await db.delete(appointments).where(eq(appointments.id, id))
        revalidatePath("/admin/dashboard/citas")
        return { success: true }
    } catch (error) {
        console.error("Delete appointment error:", error)
        return { error: "Error al eliminar cita" }
    }
}
