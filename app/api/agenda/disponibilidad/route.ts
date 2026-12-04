import { agendaRoute, text } from "@/lib/agenda/api"
import { AgendaError, availability } from "@/lib/agenda/servicio"
import { isDate } from "@/lib/agenda/reglas"

export const dynamic = "force-dynamic"

// GET ?servicio=<id>&desde=YYYY-MM-DD&dias=7&estilista=<nombre>&zona=<manos|pies|ambos>&servicioPies=<id>:
// free start times per day for that service (with servicioPies, for hands + feet services back to back).
export const GET = agendaRoute(async (req: Request) => {
    const q = new URL(req.url).searchParams
    const serviceId = text(q.get("servicio"), 64)
    if (!serviceId) throw new AgendaError("Falta el servicio.")
    const from = q.get("desde")
    if (from && !isDate(from)) throw new AgendaError("Fecha no válida.")
    return availability({
        serviceId, from, days: Number(q.get("dias")) || 7, stylist: text(q.get("estilista"), 80) || null,
        zone: q.get("zona"), feetServiceId: text(q.get("servicioPies"), 64) || null,
    })
})
