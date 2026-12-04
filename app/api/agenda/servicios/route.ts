import { agendaRoute } from "@/lib/agenda/api"
import { listActiveServices } from "@/lib/agenda/servicio"
import { ZONES } from "@/lib/agenda/reglas"

export const dynamic = "force-dynamic"

// GET: active services with their duration in minutes, and the zones a booking can be for (zona in POST /citas).
export const GET = agendaRoute(async () => ({
    servicios: (await listActiveServices()).map((s) => ({ id: s.id, nombre: s.name, duracion: s.durationMinutes })),
    zonas: ZONES,
}))
