import { db } from "@/lib/db"
import { appointments, clientFeedback } from "@/lib/schema"
import { desc, isNotNull } from "drizzle-orm"
import { ensureAgendaSchema } from "./setup"
import { parseStored } from "./reglas"

export interface ClientFeedbackEntry {
    id: string
    date: string
    service: string
    stylist: string
    rating: number | null
    comment: string | null
    updatedAt: string | null
}

export interface ClientSummary {
    phone: string
    name: string
    visits: number
    lastVisit: string | null
    averageRating: number | null
    feedback: ClientFeedbackEntry[]
}

// Clients known by phone (booked through WhatsApp or with their number), with their ratings and comments.
export async function listClients(): Promise<ClientSummary[]> {
    await ensureAgendaSchema()
    const [rows, feedback] = await Promise.all([
        db.select({
            id: appointments.id, phone: appointments.clientPhone, name: appointments.clientName, date: appointments.date,
            status: appointments.status, service: appointments.serviceDetail, details: appointments.details, stylist: appointments.stylist,
        }).from(appointments).where(isNotNull(appointments.clientPhone)).orderBy(desc(appointments.date)),
        db.select().from(clientFeedback).orderBy(desc(clientFeedback.updatedAt)),
    ])
    const byId = new Map(rows.map((r) => [r.id, r]))
    const clients = new Map<string, ClientSummary>()
    const ensure = (phone: string, name: string | null) => {
        let c = clients.get(phone)
        if (!c) clients.set(phone, c = { phone, name: name || "", visits: 0, lastVisit: null, averageRating: null, feedback: [] })
        if (!c.name && name) c.name = name
        return c
    }
    for (const r of rows) {
        if (!r.phone) continue
        const c = ensure(r.phone, r.name)
        if (r.status === "cancelada") continue
        c.visits++
        if (!c.lastVisit || r.date > c.lastVisit) c.lastVisit = r.date
    }
    for (const f of feedback) {
        const a = byId.get(f.appointmentId)
        ensure(f.clientPhone, f.clientName).feedback.push({
            id: f.id, date: a?.date || "", service: a?.service || a?.details || "", stylist: a?.stylist || "",
            rating: f.rating, comment: f.comment, updatedAt: f.updatedAt,
        })
    }
    const list = [...clients.values()]
    for (const c of list) {
        const ratings = c.feedback.map((f) => f.rating).filter((r): r is number => r != null)
        c.averageRating = ratings.length ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null
    }
    // Clients with recent feedback first, then by last visit.
    const lastFeedback = (c: ClientSummary) => Math.max(0, ...c.feedback.map((f) => parseStored(f.updatedAt) || 0))
    return list.sort((a, b) => lastFeedback(b) - lastFeedback(a) || (b.lastVisit || "").localeCompare(a.lastVisit || ""))
}
