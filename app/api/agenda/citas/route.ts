import { agendaRoute, jsonBody, text } from "@/lib/agenda/api"
import { bookFromBot, upcomingFor } from "@/lib/agenda/servicio"

export const dynamic = "force-dynamic"

// GET ?telefono=+57...: the client's upcoming appointments.
export const GET = agendaRoute(async (req: Request) => ({
    citas: await upcomingFor(text(new URL(req.url).searchParams.get("telefono"), 20)),
}))

// POST { telefono, nombre, servicioId, fecha, hora, estilista? }: books the appointment if the time is still free.
export const POST = agendaRoute(async (req: Request) => {
    const b = await jsonBody(req)
    return {
        cita: await bookFromBot({
            phone: text(b.telefono, 20), name: text(b.nombre, 120), serviceId: text(b.servicioId, 64),
            date: text(b.fecha, 10), time: text(b.hora, 5), stylist: text(b.estilista, 80) || null,
        }),
    }
})
