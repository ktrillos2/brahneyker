import { agendaRoute, jsonBody, text } from "@/lib/agenda/api"
import { saveFeedback } from "@/lib/agenda/servicio"

export const dynamic = "force-dynamic"

// POST { citaId, telefono, calificacion?, comentario? }: rating from 1 to 5 and/or a comment about an appointment.
export const POST = agendaRoute(async (req: Request) => {
    const b = await jsonBody(req)
    return saveFeedback({
        appointmentId: text(b.citaId, 64), phone: text(b.telefono, 20),
        rating: b.calificacion == null ? null : Number(b.calificacion),
        comment: typeof b.comentario === "string" ? b.comentario : null,
    })
})
