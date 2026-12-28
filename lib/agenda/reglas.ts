// Pure scheduling rules of the WhatsApp agenda (no database), shared by the API and its tests.
// The salon works in Colombia (UTC-5, no daylight saving time).

import { isHoliday } from "./festivos.ts"

// Working shifts in minutes from midnight. An appointment must start and end inside one shift.
export interface Shift { open: number; close: number }
export const WEEKDAY_SHIFTS: Shift[] = [
    { open: 8 * 60 + 30, close: 12 * 60 },
    { open: 14 * 60, close: 20 * 60 },
]
export const SUNDAY_SHIFTS: Shift[] = [{ open: 9 * 60, close: 12 * 60 }] // also public holidays
export const SLOT_STEP_MINUTES = 30
export const MIN_LEAD_MINUTES = 60 // earliest bookable start from now, so the 30-minute reminder makes sense
export const MAX_DAYS_AHEAD = 60
// Until the owner gives each service its own duration, new services last 2 hours.
export const DEFAULT_SERVICE_MINUTES = 120
export const ALLOWED_DURATIONS = [30, 60, 90, 120, 150, 180, 210, 240] as const

const MINUTE = 60_000
const HOUR = 60 * MINUTE

// Reminder and cancellation windows, relative to the appointment start.
export const DAY_REMINDER_BEFORE = 24 * HOUR
export const DAY_REMINDER_LATEST_BEFORE = 2 * HOUR
export const DAY_REMINDER_MIN_BOOKED_BEFORE = 23 * HOUR // booked later than this: the booking confirmation is enough
export const SHORT_REMINDER_BEFORE = 30 * MINUTE
export const SHORT_REMINDER_LATEST_BEFORE = 20 * MINUTE
export const CANCEL_UNCONFIRMED_BEFORE = 15 * MINUTE // 15 minutes after the 30-minute reminder
export const RATING_AFTER_END = 30 * MINUTE
export const RATING_LATEST_AFTER_END = 6 * HOUR

const DATE = /^\d{4}-\d{2}-\d{2}$/
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/

// The date must exist: 2026-02-30 is rejected instead of being read as March 2.
export const isDate = (v: unknown): v is string => {
    if (typeof v !== "string" || !DATE.test(v)) return false
    const parsed = new Date(`${v}T00:00:00Z`)
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === v
}
export const isTime = (v: unknown): v is string => typeof v === "string" && TIME.test(v)

export const timeToMinutes = (time: string) => {
    const [h, m] = time.split(":").map(Number)
    return h * 60 + m
}
export const minutesToTime = (minutes: number) =>
    `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`

// Epoch milliseconds of a Bogotá local date and time.
export const startEpoch = (date: string, time: string) => Date.parse(`${date}T${time}:00-05:00`)

export const shiftsFor = (date: string): Shift[] =>
    new Date(`${date}T00:00:00Z`).getUTCDay() === 0 || isHoliday(date) ? SUNDAY_SHIFTS : WEEKDAY_SHIFTS

const clock = (minutes: number) => {
    const h = Math.floor(minutes / 60)
    const m = String(minutes % 60).padStart(2, "0")
    return `${h % 12 || 12}:${m} ${h < 12 ? "a.m." : "p.m."}`
}
export const hoursLabel = (date: string) =>
    shiftsFor(date).map((s) => `de ${clock(s.open)} a ${clock(s.close)}`).join(" y ")

export const bogotaDate = (epoch: number) => new Date(epoch - 5 * HOUR).toISOString().slice(0, 10)

export function addDays(date: string, days: number) {
    const d = new Date(`${date}T00:00:00Z`)
    d.setUTCDate(d.getUTCDate() + days)
    return d.toISOString().slice(0, 10)
}

export const isAllowedDuration = (v: unknown): v is number =>
    typeof v === "number" && (ALLOWED_DURATIONS as readonly number[]).includes(v)

// Colombian numbers are stored with their country code (+57...). Returns "" when it is not a phone number.
export function normalizePhone(raw: unknown) {
    const digits = String(raw ?? "").replace(/\D/g, "")
    if (/^3\d{9}$/.test(digits)) return `+57${digits}`
    if (digits.length >= 8 && digits.length <= 15) return `+${digits}`
    return ""
}

export interface BusyBlock { stylist: string; time: string; duration: number | null }

const overlaps = (aStart: number, aEnd: number, bStart: number, bEnd: number) => Math.max(aStart, bStart) < Math.min(aEnd, bEnd)

// Stylists free for [start, start + duration) given the day's non-cancelled appointments.
export function freeStylists(stylists: string[], busy: BusyBlock[], startMinutes: number, duration: number) {
    const end = startMinutes + duration
    return stylists.filter((s) => !busy.some((b) => {
        if (b.stylist !== s) return false
        const bStart = timeToMinutes(b.time)
        return overlaps(startMinutes, end, bStart, bStart + (b.duration || 60))
    }))
}

export interface Slot { time: string; stylists: string[] }

// Free start times of one day for a service, every 30 minutes, inside opening hours and after the minimum lead time.
export function daySlots(date: string, duration: number, stylists: string[], busy: BusyBlock[], nowMs: number): Slot[] {
    const slots: Slot[] = []
    for (const { open, close } of shiftsFor(date)) {
        for (let start = open; start + duration <= close; start += SLOT_STEP_MINUTES) {
            const time = minutesToTime(start)
            if (startEpoch(date, time) < nowMs + MIN_LEAD_MINUTES * MINUTE) continue
            const free = freeStylists(stylists, busy, start, duration)
            if (free.length) slots.push({ time, stylists: free })
        }
    }
    return slots
}

// Why a requested start cannot be booked, or null if the time itself is acceptable.
export function startProblem(date: string, time: string, duration: number, nowMs: number): string | null {
    if (!isDate(date) || !isTime(time)) return "Fecha u hora no válida."
    const start = timeToMinutes(time)
    if (start % SLOT_STEP_MINUTES !== 0) return "Las citas empiezan en punto o a la media hora."
    if (!shiftsFor(date).some((s) => start >= s.open && start + duration <= s.close)) {
        return `Ese día se atiende ${hoursLabel(date)}, y la cita debe terminar antes de cada cierre.`
    }
    const epoch = startEpoch(date, time)
    if (epoch < nowMs + MIN_LEAD_MINUTES * MINUTE) return "Ese horario ya no se puede agendar."
    // Same calendar-day limit as the availability shown to the client.
    if (date > addDays(bogotaDate(nowMs), MAX_DAYS_AHEAD)) return `Solo se agenda hasta ${MAX_DAYS_AHEAD} días adelante.`
    return null
}

export type TaskKind = "confirmacion" | "recordatorio_dia" | "recordatorio_30" | "calificacion"

export interface AgendaAppointment {
    date: string
    time: string
    duration: number | null
    status: string
    source: string | null
    createdAt: string | null
    confirmationSentAt: string | null
    reminderDaySentAt: string | null
    reminder30SentAt: string | null
    ratingSentAt: string | null
}

// SQLite CURRENT_TIMESTAMP is "YYYY-MM-DD HH:MM:SS" in UTC; ISO strings parse as they are.
export function parseStored(v: string | null) {
    if (!v) return NaN
    return Date.parse(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(v) ? `${v.replace(" ", "T")}Z` : v)
}

// Which WhatsApp messages are due now for an appointment that has reminders turned on.
export function dueTasks(a: AgendaAppointment, nowMs: number): TaskKind[] {
    if (a.status === "cancelada") return []
    const start = startEpoch(a.date, a.time)
    const end = start + (a.duration || 60) * MINUTE
    const created = parseStored(a.createdAt)
    const due: TaskKind[] = []
    if (!a.confirmationSentAt && nowMs < start - SHORT_REMINDER_BEFORE) due.push("confirmacion")
    if (!a.reminderDaySentAt && nowMs >= start - DAY_REMINDER_BEFORE && nowMs < start - DAY_REMINDER_LATEST_BEFORE && created <= start - DAY_REMINDER_MIN_BOOKED_BEFORE) due.push("recordatorio_dia")
    if (!a.reminder30SentAt && nowMs >= start - SHORT_REMINDER_BEFORE && nowMs < start - SHORT_REMINDER_LATEST_BEFORE) due.push("recordatorio_30")
    if (!a.ratingSentAt && nowMs >= end + RATING_AFTER_END && nowMs < end + RATING_LATEST_AFTER_END) due.push("calificacion")
    return due
}

// Pending appointments that got the 30-minute reminder and were never confirmed are cancelled 15 minutes before.
export const shouldCancelUnconfirmed = (a: AgendaAppointment & { clientConfirmedAt: string | null }, nowMs: number) =>
    a.status === "pendiente" && !a.clientConfirmedAt && !!a.reminder30SentAt && nowMs >= startEpoch(a.date, a.time) - CANCEL_UNCONFIRMED_BEFORE

export function durationLabel(minutes: number) {
    const h = Math.floor(minutes / 60), m = minutes % 60
    if (!h) return `${m} min`
    return m ? `${h} h ${m} min` : `${h} h`
}

// Employees who do a service: those with it marked, plus those with no services marked (they do everything).
// Assignments to services that no longer exist or are inactive are ignored (pass only active service ids).
export function stylistsForService(
    employees: { id: string; name: string }[],
    assignments: { employeeId: string; serviceId: string }[],
    serviceId: string,
    existingServiceIds: Set<string>,
) {
    const marked = new Map<string, Set<string>>()
    for (const a of assignments) {
        if (!existingServiceIds.has(a.serviceId)) continue
        if (!marked.has(a.employeeId)) marked.set(a.employeeId, new Set())
        marked.get(a.employeeId)!.add(a.serviceId)
    }
    return employees.filter((e) => !marked.has(e.id) || marked.get(e.id)!.has(serviceId)).map((e) => e.name)
}

// Nail services can be booked for the hands, the feet or both.
export const ZONES = { manos: "Manos", pies: "Pies", ambos: "Manos y pies" } as const
export type Zone = keyof typeof ZONES

// Accepts the zone key or its name, ignoring case and accents ("Manos y pies" and "ambos" mean the same).
// Returns null when nothing was given and undefined when the value is not a zone.
export function parseZone(v: unknown): Zone | null | undefined {
    if (v == null || v === "") return null
    if (typeof v !== "string") return undefined
    const key = v.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    if (key === "manos") return "manos"
    if (key === "pies") return "pies"
    if (key === "ambos" || key === "manos y pies") return "ambos"
    return undefined
}

// How the service is shown and stored: "Polygel - Pies". Without a zone, just the service name.
export const serviceWithZone = (name: string, zone: Zone | null) => (zone ? `${name} - ${ZONES[zone]}` : name)

// The zone saved in an appointment's service text, if any.
export function zoneOf(serviceDetail: string | null | undefined, serviceName: string | null | undefined): Zone | null {
    if (!serviceDetail || !serviceName) return null
    if (/^Manos: .+ · Pies: .+$/.test(serviceDetail)) return "ambos"
    for (const zone of Object.keys(ZONES) as Zone[]) {
        if (serviceDetail === serviceWithZone(serviceName, zone)) return zone
    }
    return null
}

// Text saved for an appointment with one service for the hands and another for the feet.
const SPLIT_LABEL = /^Manos: (.+) · Pies: (.+)$/

// The service text of a booking: "Polygel", "Polygel - Pies", or, with a different feet service,
// "Manos: Polygel · Pies: Tradicional".
export function bookingLabel(serviceName: string, zone: Zone | null, feetServiceName?: string | null) {
    if (feetServiceName && feetServiceName !== serviceName) return `Manos: ${serviceName} · Pies: ${feetServiceName}`
    return serviceWithZone(serviceName, zone)
}

// The feet service name of a split booking text, if it is one.
export function feetServiceOf(serviceDetail: string | null | undefined) {
    return serviceDetail?.match(SPLIT_LABEL)?.[2] ?? null
}
