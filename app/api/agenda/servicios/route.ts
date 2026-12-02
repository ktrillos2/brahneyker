import { agendaRoute } from "@/lib/agenda/api"
import { listActiveServices } from "@/lib/agenda/servicio"

export const dynamic = "force-dynamic"

// GET: active services with their duration in minutes.
export const GET = agendaRoute(async () => ({
    servicios: (await listActiveServices()).map((s) => ({ id: s.id, nombre: s.name, duracion: s.durationMinutes })),
}))
