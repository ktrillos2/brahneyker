import { createHash, timingSafeEqual } from "node:crypto"
import { NextResponse } from "next/server"
import { AgendaError } from "./servicio"

const MIN_SECRET_LENGTH = 32

// Only the K&T office server calls the agenda API, with the shared secret in AGENDA_API_SECRET.
export function authorized(req: Request) {
    const secret = process.env.AGENDA_API_SECRET || ""
    if (secret.length < MIN_SECRET_LENGTH) return false
    const header = req.headers.get("authorization") || ""
    const token = header.startsWith("Bearer ") ? header.slice(7) : ""
    const digest = (v: string) => createHash("sha256").update(v).digest()
    return !!token && timingSafeEqual(digest(token), digest(secret))
}

// Wraps a route handler: checks the secret and turns errors into JSON without internal details.
export function agendaRoute<C>(handler: (req: Request, context: C) => Promise<unknown>) {
    return async (req: Request, context: C) => {
        if (!authorized(req)) return NextResponse.json({ error: "No autorizado" }, { status: 401 })
        try {
            return NextResponse.json(await handler(req, context))
        } catch (error) {
            if (error instanceof AgendaError) return NextResponse.json({ error: error.message }, { status: error.status })
            console.error("Agenda API error:", error)
            return NextResponse.json({ error: "Error interno" }, { status: 500 })
        }
    }
}

export async function jsonBody(req: Request): Promise<Record<string, unknown>> {
    try {
        const body = await req.json()
        if (body && typeof body === "object" && !Array.isArray(body)) return body as Record<string, unknown>
    } catch { /* invalid JSON falls through */ }
    throw new AgendaError("Cuerpo JSON no válido.")
}

export const text = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "")
