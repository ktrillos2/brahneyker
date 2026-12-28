import { test } from "node:test"
import assert from "node:assert/strict"
import { holidays } from "./festivos.ts"
import { addDays, daySlots, dueTasks, freeStylists, isDate, normalizePhone, bookingLabel, feetServiceOf, parseZone, serviceWithZone, shouldCancelUnconfirmed, startEpoch, startProblem, stylistsForService, zoneOf, type AgendaAppointment } from "./reglas.ts"

const MIN = 60_000
const HOUR = 60 * MIN
// 2026-12-10 06:00 a.m. in Bogotá
const EARLY = startEpoch("2026-12-10", "06:00")

const base = (over: Partial<AgendaAppointment & { clientConfirmedAt: string | null }> = {}) => ({
    date: "2026-12-11", time: "10:00", duration: 60, status: "pendiente", source: "bot",
    createdAt: "2026-12-01 15:00:00", confirmationSentAt: "2026-12-01T15:00:00Z",
    reminderDaySentAt: null, reminder30SentAt: null, ratingSentAt: null, clientConfirmedAt: null,
    ...over,
})

test("Bogotá times are UTC-5", () => {
    assert.equal(new Date(startEpoch("2026-12-10", "08:00")).toISOString(), "2026-12-10T13:00:00.000Z")
})

test("weekday slots fit in 8:30-12:00 or 2:00-8:00 p.m. and the service must end by each closing", () => {
    const slots = daySlots("2026-12-10", 180, ["Ana"], [], EARLY)
    assert.deepEqual(slots.map((s) => s.time).slice(0, 3), ["08:30", "09:00", "14:00"])
    assert.equal(slots.at(-1)!.time, "17:00")
    assert.deepEqual(daySlots("2026-12-10", 60, ["Ana"], [], EARLY).filter((s) => s.time < "13:00").at(-1)!.time, "11:00")
    assert.deepEqual(daySlots("2026-12-10", 120, ["Ana"], [], EARLY).filter((s) => s.time < "13:00").at(-1)!.time, "10:00")
    assert.ok(slots.every((s) => s.time.endsWith(":00") || s.time.endsWith(":30")))
})

test("busy stylists are skipped and another free stylist is offered", () => {
    const busy = [{ stylist: "Ana", time: "09:00", duration: 120 }]
    assert.deepEqual(freeStylists(["Ana", "Bea"], busy, 9 * 60 + 30, 60), ["Bea"])
    assert.deepEqual(freeStylists(["Ana"], busy, 11 * 60, 60), ["Ana"])
    const slots = daySlots("2026-12-10", 60, ["Ana"], busy, EARLY)
    assert.ok(!slots.some((s) => ["08:30", "09:00", "10:30"].includes(s.time)))
    assert.ok(slots.some((s) => s.time === "11:00") && slots.some((s) => s.time === "14:00"))
})

test("nothing is offered less than an hour from now", () => {
    const now = startEpoch("2026-12-10", "10:10")
    assert.equal(daySlots("2026-12-10", 60, ["Ana"], [], now)[0].time, "14:00")
    assert.match(startProblem("2026-12-10", "11:00", 60, now)!, /ya no se puede/)
    assert.equal(startProblem("2026-12-10", "14:00", 60, now), null)
    assert.match(startProblem("2026-12-10", "11:30", 60, now)!, /de 8:30 a.m. a 12:00 p.m. y de 2:00 p.m. a 8:00 p.m./)
    assert.match(startProblem("2026-12-10", "19:30", 60, now)!, /8:00 p.m./)
    assert.match(startProblem("2026-12-10", "12:15", 60, now)!, /media hora/)
})

test("phones are stored with the country code", () => {
    assert.equal(normalizePhone("300 123 4567"), "+573001234567")
    assert.equal(normalizePhone("+57 300-123-4567"), "+573001234567")
    assert.equal(normalizePhone("abc"), "")
})

test("the day reminder goes 24 hours before, only for appointments booked earlier", () => {
    const start = startEpoch("2026-12-11", "10:00")
    assert.deepEqual(dueTasks(base(), start - 25 * HOUR), [])
    assert.deepEqual(dueTasks(base(), start - 24 * HOUR), ["recordatorio_dia"])
    assert.deepEqual(dueTasks(base({ createdAt: new Date(start - 5 * HOUR).toISOString() }), start - 4 * HOUR), [])
})

test("the 30-minute reminder, then cancellation 15 minutes before if not confirmed", () => {
    const start = startEpoch("2026-12-11", "10:00")
    assert.deepEqual(dueTasks(base({ reminderDaySentAt: "x" }), start - 30 * MIN), ["recordatorio_30"])
    assert.deepEqual(dueTasks(base({ reminderDaySentAt: "x" }), start - 19 * MIN), [])
    const sent = base({ reminderDaySentAt: "x", reminder30SentAt: "y" })
    assert.equal(shouldCancelUnconfirmed(sent, start - 16 * MIN), false)
    assert.equal(shouldCancelUnconfirmed(sent, start - 15 * MIN), true)
    assert.equal(shouldCancelUnconfirmed({ ...sent, status: "confirmada", clientConfirmedAt: "z" }, start - 15 * MIN), false)
    // Without the 30-minute reminder there is no automatic cancellation.
    assert.equal(shouldCancelUnconfirmed(base(), start), false)
})

test("the rating goes 30 minutes after the appointment ends, never for a cancelled one", () => {
    const end = startEpoch("2026-12-11", "10:00") + 2 * HOUR
    const done = base({ duration: 120, status: "confirmada", reminderDaySentAt: "x", reminder30SentAt: "y" })
    assert.deepEqual(dueTasks(done, end + 29 * MIN), [])
    assert.deepEqual(dueTasks(done, end + 30 * MIN), ["calificacion"])
    assert.deepEqual(dueTasks({ ...done, status: "cancelada" }, end + 30 * MIN), [])
})

test("appointments made in the panel get a confirmation message", () => {
    const now = startEpoch("2026-12-05", "09:00")
    assert.deepEqual(dueTasks(base({ source: "admin", confirmationSentAt: null, createdAt: "2026-12-05 13:59:00" }), now), ["confirmacion"])
})

test("dates that do not exist are rejected", () => {
    assert.equal(isDate("2026-02-30"), false)
    assert.equal(isDate("2026-02-28"), true)
})

test("the last bookable day accepts any hour, like the availability shown", () => {
    const now = startEpoch("2026-12-10", "08:00")
    assert.equal(startProblem(addDays("2026-12-10", 60), "17:00", 60, now), null)
    assert.match(startProblem(addDays("2026-12-10", 61), "09:00", 60, now)!, /60 días/)
})

test("cada servicio solo lo ofrecen las empleadas que lo hacen", () => {
    const team = [{ id: "d", name: "Damaris" }, { id: "l", name: "Lizday" }, { id: "s", name: "Stefanny" }]
    const asignadas = [{ employeeId: "d", serviceId: "unas" }, { employeeId: "l", serviceId: "cabello" }, { employeeId: "l", serviceId: "borrado" }]
    const existentes = new Set(["unas", "cabello"])
    assert.deepEqual(stylistsForService(team, asignadas, "unas", existentes), ["Damaris", "Stefanny"])
    assert.deepEqual(stylistsForService(team, asignadas, "cabello", existentes), ["Lizday", "Stefanny"])
    // Una asignación a un servicio borrado no cuenta.
    assert.deepEqual(stylistsForService([{ id: "x", name: "Ana" }], [{ employeeId: "x", serviceId: "borrado" }], "unas", existentes), ["Ana"])
})

test("zones: hands, feet or both", () => {
    assert.equal(parseZone("manos"), "manos")
    assert.equal(parseZone(" Pies "), "pies")
    assert.equal(parseZone("Manos y pies"), "ambos")
    assert.equal(parseZone("AMBOS"), "ambos")
    assert.equal(parseZone(""), null)
    assert.equal(parseZone(undefined), null)
    assert.equal(parseZone("cabello"), undefined)
    assert.equal(parseZone("toString"), undefined)
    assert.equal(serviceWithZone("Polygel", "pies"), "Polygel - Pies")
    assert.equal(serviceWithZone("Polygel", null), "Polygel")
    assert.equal(zoneOf("Polygel - Manos y pies", "Polygel"), "ambos")
    assert.equal(zoneOf("Polygel", "Polygel"), null)
})

test("hands and feet can be different services", () => {
    assert.equal(bookingLabel("Polygel", "ambos", "Tradicional"), "Manos: Polygel · Pies: Tradicional")
    assert.equal(bookingLabel("Polygel", "ambos", "Polygel"), "Polygel - Manos y pies")
    assert.equal(bookingLabel("Polygel", "pies", null), "Polygel - Pies")
    assert.equal(feetServiceOf("Manos: Polygel · Pies: Tradicional"), "Tradicional")
    assert.equal(feetServiceOf("Polygel - Pies"), null)
    assert.equal(zoneOf("Manos: Polygel · Pies: Tradicional", "Polygel"), "ambos")
})

test("Sundays and public holidays are open from 9:00 a.m. to 12:00 p.m.", () => {
    const now = Date.parse("2026-12-01T12:00:00Z")
    for (const day of ["2026-12-06", "2026-12-08"]) {
        assert.deepEqual(daySlots(day, 120, ["Ana"], [], now).map((s) => s.time), ["09:00", "09:30", "10:00"])
        assert.equal(daySlots(day, 60, ["Ana"], [], now).at(-1)!.time, "11:00")
        assert.match(startProblem(day, "08:30", 60, now)!, /de 9:00 a.m. a 12:00 p.m./)
    }
    assert.equal(daySlots("2026-12-06", 300, ["Ana"], [], now).length, 0)
})

test("Colombian holidays follow the Emiliani law and Easter", () => {
    const y2026 = holidays(2026)
    for (const d of ["2026-01-01", "2026-01-12", "2026-03-23", "2026-04-02", "2026-04-03", "2026-05-18", "2026-06-08", "2026-06-15", "2026-12-08", "2026-12-25"]) {
        assert.ok(y2026.has(d), d)
    }
    assert.ok(!y2026.has("2026-01-06") && !y2026.has("2026-12-10"))
    assert.equal(y2026.size, 18)
})
