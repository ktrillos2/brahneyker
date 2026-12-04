"use server"

import { db } from "@/lib/db"
import { employeeServices, services } from "@/lib/schema"
import { asc, eq, sql } from "drizzle-orm"
import { verifySession } from "@/lib/auth"
import { revalidatePath } from "next/cache"
import { ensureAgendaSchema } from "@/lib/agenda/setup"
import { isAllowedDuration } from "@/lib/agenda/reglas"

const MAX_NAME = 80

function revalidateServiceViews() {
    revalidatePath("/admin/dashboard/servicios")
    revalidatePath("/admin/dashboard/citas")
}

async function nameTaken(name: string, exceptId?: string) {
    const rows = await db.select({ id: services.id }).from(services).where(sql`lower(${services.name}) = lower(${name})`)
    return rows.some((r) => r.id !== exceptId)
}

function validate(rawName: string, duration: number) {
    const name = rawName.trim().slice(0, MAX_NAME)
    if (!name) return { error: "Escribe el nombre del servicio" }
    if (!isAllowedDuration(duration)) return { error: "Elige una duración válida" }
    return { name }
}

export async function getServices(onlyActive = false) {
    await verifySession()
    await ensureAgendaSchema()
    const query = db.select().from(services).orderBy(asc(services.sortOrder), asc(services.name))
    return onlyActive ? query.where(eq(services.active, true)) : query
}

export async function createService(rawName: string, duration: number) {
    await verifySession()
    const v = validate(rawName, duration)
    if (v.error) return { error: v.error }
    try {
        await ensureAgendaSchema()
        if (await nameTaken(v.name!)) return { error: "Ya existe un servicio con ese nombre" }
        const [{ maxOrder }] = await db.select({ maxOrder: sql<number>`coalesce(max(${services.sortOrder}), -1)` }).from(services)
        await db.insert(services).values({ id: crypto.randomUUID(), name: v.name!, durationMinutes: duration, sortOrder: maxOrder + 1 })
        revalidateServiceViews()
        return { success: true }
    } catch (error) {
        console.error("Create service error:", error)
        return { error: "Error al crear el servicio" }
    }
}

export async function updateService(id: string, rawName: string, duration: number, active: boolean) {
    await verifySession()
    const v = validate(rawName, duration)
    if (v.error) return { error: v.error }
    try {
        await ensureAgendaSchema()
        if (await nameTaken(v.name!, id)) return { error: "Ya existe un servicio con ese nombre" }
        const [row] = await db.update(services).set({ name: v.name!, durationMinutes: duration, active: !!active })
            .where(eq(services.id, id)).returning({ id: services.id })
        if (!row) return { error: "Servicio no encontrado" }
        revalidateServiceViews()
        return { success: true }
    } catch (error) {
        console.error("Update service error:", error)
        return { error: "Error al guardar el servicio" }
    }
}

// Booked appointments keep the service name and duration, so deleting a service does not change them.
export async function deleteService(id: string) {
    await verifySession()
    try {
        await ensureAgendaSchema()
        await db.batch([
            db.delete(employeeServices).where(eq(employeeServices.serviceId, id)),
            db.delete(services).where(eq(services.id, id)),
        ])
        revalidateServiceViews()
        return { success: true }
    } catch (error) {
        console.error("Delete service error:", error)
        return { error: "Error al eliminar el servicio" }
    }
}
