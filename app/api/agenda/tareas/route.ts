import { agendaRoute, jsonBody, text } from "@/lib/agenda/api"
import { AgendaError, isTaskKind, releaseTask, runDueTasks } from "@/lib/agenda/servicio"

export const dynamic = "force-dynamic"

const MAX_PHONES = 50

// POST { telefonos? }: cancels unconfirmed appointments and returns the WhatsApp messages due now (already claimed).
// POST { liberar: { id, tipo } }: a message that could not be sent goes back to pending.
export const POST = agendaRoute(async (req: Request) => {
    const b = await jsonBody(req)
    if (b.liberar && typeof b.liberar === "object") {
        const { id, tipo } = b.liberar as Record<string, unknown>
        if (!text(id, 64) || !isTaskKind(tipo)) throw new AgendaError("Tarea no válida.")
        await releaseTask(text(id, 64), tipo)
        return { ok: true }
    }
    const phones = Array.isArray(b.telefonos) ? b.telefonos.slice(0, MAX_PHONES).map((p) => text(p, 20)) : null
    return runDueTasks({ phones })
})
