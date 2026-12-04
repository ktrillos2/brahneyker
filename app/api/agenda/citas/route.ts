import { agendaRoute, jsonBody, text } from "@/lib/agenda/api"
import { bookFromBot, knownNameFor, upcomingFor } from "@/lib/agenda/servicio"

export const dynamic = "force-dynamic"

// GET ?telefono=+57...: the client's upcoming appointments and the name already saved for that phone.
export const GET = agendaRoute(async (req: Request) => {
    const phone = text(new URL(req.url).searchParams.get("telefono"), 20)
    const [citas, nombre] = await Promise.all([upcomingFor(phone), knownNameFor(phone)])
    return { citas, nombre }
})

// POST { telefono, nombre, servicioId, fecha, hora, estilista?, zona?, servicioPiesId? }: books the appointment if the time is still free.
// zona: "manos", "pies" or "ambos" (optional); it is saved with the service, e.g. "Polygel - Pies".
// servicioPiesId: a different service for the feet (zona ambos), e.g. hands Polygel and feet Tradicional;
// the appointment then lasts both services and goes to an employee who does both.
export const POST = agendaRoute(async (req: Request) => {
    const b = await jsonBody(req)
    return {
        cita: await bookFromBot({
            phone: text(b.telefono, 20), name: text(b.nombre, 120), serviceId: text(b.servicioId, 64),
            date: text(b.fecha, 10), time: text(b.hora, 5), stylist: text(b.estilista, 80) || null, zone: b.zona,
            feetServiceId: text(b.servicioPiesId, 64) || null,
        }),
    }
})
