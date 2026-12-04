"use server"

import { db } from "@/lib/db"
import { appointments, dailyOperations, employeeServices, employees, services } from "@/lib/schema"
import { eq, inArray, sql } from "drizzle-orm"
import { verifySession } from "@/lib/auth"
import { revalidatePath } from "next/cache"
import { ensureEmployeesTable, listEmployees } from "@/lib/employees"
import { ensureAgendaSchema } from "@/lib/agenda/setup"

function revalidateEmployeeViews() {
    revalidatePath("/admin/dashboard/empleadas")
    revalidatePath("/admin/dashboard/citas")
    revalidatePath("/admin/dashboard/daily-invoices")
    revalidatePath("/admin/dashboard/ingresos")
}

async function nameTaken(name: string, exceptId?: string) {
    const rows = await db.select({ id: employees.id })
        .from(employees)
        .where(sql`lower(${employees.name}) = lower(${name})`)
    return rows.some((r) => r.id !== exceptId)
}

export async function getEmployees(onlyActive = false) {
    await verifySession()
    return listEmployees(onlyActive)
}

export async function createEmployee(rawName: string) {
    await verifySession()
    const name = rawName.trim()
    if (!name) return { error: "Escribe el nombre de la empleada" }

    try {
        await ensureEmployeesTable()
        if (await nameTaken(name)) return { error: "Ya existe una empleada con ese nombre" }

        const [{ maxOrder }] = await db.select({ maxOrder: sql<number>`coalesce(max(${employees.sortOrder}), -1)` }).from(employees)
        await db.insert(employees).values({ id: crypto.randomUUID(), name, sortOrder: maxOrder + 1 })
        revalidateEmployeeViews()
        return { success: true }
    } catch (error) {
        console.error("Create employee error:", error)
        return { error: "Error al crear empleada" }
    }
}

// Renaming keeps the person's history: past appointments and services move to the new name.
export async function renameEmployee(id: string, rawName: string) {
    await verifySession()
    const name = rawName.trim()
    if (!name) return { error: "Escribe el nombre de la empleada" }

    try {
        await ensureEmployeesTable()
        const current = await db.select().from(employees).where(eq(employees.id, id)).get()
        if (!current) return { error: "Empleada no encontrada" }
        if (current.name === name) return { success: true }
        if (await nameTaken(name, id)) return { error: "Ya existe una empleada con ese nombre" }

        await db.batch([
            db.update(employees).set({ name }).where(eq(employees.id, id)),
            db.update(appointments).set({ stylist: name }).where(eq(appointments.stylist, current.name)),
            db.update(dailyOperations).set({ stylist: name }).where(eq(dailyOperations.stylist, current.name)),
        ])
        revalidateEmployeeViews()
        return { success: true }
    } catch (error) {
        console.error("Rename employee error:", error)
        return { error: "Error al cambiar el nombre" }
    }
}

export async function moveEmployee(id: string, direction: -1 | 1) {
    await verifySession()
    try {
        const list = await listEmployees()
        const index = list.findIndex((e) => e.id === id)
        const target = index + direction
        if (index === -1 || target < 0 || target >= list.length) return { success: true }

        const reordered = [...list]
        ;[reordered[index], reordered[target]] = [reordered[target], reordered[index]]
        await db.batch(reordered.map((e, i) =>
            db.update(employees).set({ sortOrder: i }).where(eq(employees.id, e.id))
        ) as [any, ...any[]])
        revalidateEmployeeViews()
        return { success: true }
    } catch (error) {
        console.error("Move employee error:", error)
        return { error: "Error al reordenar" }
    }
}

// Past appointments and services keep the employee's name, so deleting does not erase history.
export async function deleteEmployee(id: string) {
    await verifySession()
    try {
        await ensureEmployeesTable()
        await ensureAgendaSchema()
        await db.batch([
            db.delete(employeeServices).where(eq(employeeServices.employeeId, id)),
            db.delete(employees).where(eq(employees.id, id)),
        ])
        revalidateEmployeeViews()
        return { success: true }
    } catch (error) {
        console.error("Delete employee error:", error)
        return { error: "Error al eliminar empleada" }
    }
}

// Shows or hides an employee in the WhatsApp bot (she stays in the admin agenda either way).
export async function setEmployeeInBot(id: string, inBot: boolean) {
    await verifySession()
    if (typeof id !== "string" || !id || typeof inBot !== "boolean") return { error: "Datos no válidos" }
    try {
        await ensureEmployeesTable()
        const updated = await db.update(employees).set({ inBot }).where(eq(employees.id, id)).returning({ id: employees.id })
        if (!updated.length) return { error: "Empleada no encontrada" }
        revalidateEmployeeViews()
        return { success: true }
    } catch (error) {
        console.error("Set employee in bot error:", error)
        return { error: "Error al actualizar empleada" }
    }
}

const MAX_SERVICES_PER_EMPLOYEE = 100

// Replaces the services an employee does. None marked means she is offered for every service.
export async function setEmployeeServices(id: string, rawServiceIds: unknown) {
    await verifySession()
    if (typeof id !== "string" || !id) return { error: "Empleada no encontrada" }
    if (!Array.isArray(rawServiceIds) || rawServiceIds.length > MAX_SERVICES_PER_EMPLOYEE) return { error: "Servicios no válidos" }
    const wanted = [...new Set(rawServiceIds.filter((v): v is string => typeof v === "string" && v.length > 0 && v.length <= 64))]

    try {
        await ensureEmployeesTable()
        await ensureAgendaSchema()
        const employee = await db.select({ id: employees.id }).from(employees).where(eq(employees.id, id)).get()
        if (!employee) return { error: "Empleada no encontrada" }
        const valid = wanted.length
            ? (await db.select({ id: services.id }).from(services).where(inArray(services.id, wanted))).map((r) => r.id)
            : []
        if (valid.length !== wanted.length) return { error: "Uno de los servicios ya no existe; recarga la página" }

        await db.batch([
            db.delete(employeeServices).where(eq(employeeServices.employeeId, id)),
            ...valid.map((serviceId) => db.insert(employeeServices).values({ employeeId: id, serviceId })),
        ] as [any, ...any[]])
        revalidateEmployeeViews()
        return { success: true }
    } catch (error) {
        console.error("Set employee services error:", error)
        return { error: "Error al guardar los servicios" }
    }
}
