import { agendaRoute, jsonBody, text } from "@/lib/agenda/api"
import { AgendaError, cancelByClient, confirmByClient } from "@/lib/agenda/servicio"

export const dynamic = "force-dynamic"

// POST { accion: "confirmar" | "cancelar", telefono }: the client confirms or cancels one of their appointments.
export const POST = agendaRoute(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
    const { id } = await params
    const b = await jsonBody(req)
    const phone = text(b.telefono, 20)
    if (b.accion === "confirmar") return { cita: await confirmByClient(id, phone) }
    if (b.accion === "cancelar") return { cita: await cancelByClient(id, phone) }
    throw new AgendaError("Acción no válida.")
})
