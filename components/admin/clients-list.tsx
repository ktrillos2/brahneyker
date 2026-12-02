"use client"

import { useMemo, useState } from "react"
import { MessageSquareText, Search, Star } from "lucide-react"

import type { ClientSummary } from "@/lib/agenda/clientes"
import { Input } from "@/components/ui/input"

const RATING_MAX = 5

function Stars({ value, label }: { value: number; label: string }) {
    return (
        <span className="inline-flex items-center gap-0.5" role="img" aria-label={label}>
            {Array.from({ length: RATING_MAX }, (_, i) => (
                <Star key={i} aria-hidden className={`h-4 w-4 ${i < Math.round(value) ? "fill-primary text-primary" : "text-muted-foreground/40"}`} />
            ))}
        </span>
    )
}

const formatDate = (date: string) =>
    date ? new Date(`${date}T12:00:00`).toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" }) : ""

export function ClientsList({ clients }: { clients: ClientSummary[] }) {
    const [query, setQuery] = useState("")
    const [onlyFeedback, setOnlyFeedback] = useState(false)

    const visible = useMemo(() => {
        const q = query.trim().toLowerCase()
        return clients.filter((c) =>
            (!onlyFeedback || c.feedback.length > 0) &&
            (!q || c.name.toLowerCase().includes(q) || c.phone.includes(q.replace(/\s/g, ""))))
    }, [clients, query, onlyFeedback])

    const rated = clients.flatMap((c) => c.feedback.map((f) => f.rating)).filter((r): r is number => r != null)
    const average = rated.length ? Math.round((rated.reduce((a, b) => a + b, 0) / rated.length) * 10) / 10 : null
    const comments = clients.reduce((n, c) => n + c.feedback.filter((f) => f.comment).length, 0)

    return (
        <section className="space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-500 motion-reduce:animate-none">
            <header className="space-y-1">
                <h1 className="text-3xl font-bold tracking-tight">Clientes</h1>
                <p className="text-muted-foreground">Calificaciones y comentarios que dejan las clientas por WhatsApp después de cada cita.</p>
            </header>

            <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-lg border bg-card p-4">
                    <dt className="text-sm text-muted-foreground">Clientes</dt>
                    <dd className="text-2xl font-semibold">{clients.length}</dd>
                </div>
                <div className="rounded-lg border bg-card p-4">
                    <dt className="text-sm text-muted-foreground">Calificación promedio</dt>
                    <dd className="text-2xl font-semibold flex items-center gap-2">
                        {average ?? "Sin calificaciones"}
                        {average !== null && <Stars value={average} label={`${average} de ${RATING_MAX}`} />}
                    </dd>
                </div>
                <div className="rounded-lg border bg-card p-4">
                    <dt className="text-sm text-muted-foreground">Comentarios</dt>
                    <dd className="text-2xl font-semibold">{comments}</dd>
                </div>
            </dl>

            <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
                <div className="relative flex-1">
                    <Search aria-hidden className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <label htmlFor="client-search" className="sr-only">Buscar cliente por nombre o teléfono</label>
                    <Input id="client-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar por nombre o teléfono" className="pl-9" />
                </div>
                <label className="flex items-center gap-2 text-sm text-muted-foreground cursor-pointer">
                    <input type="checkbox" checked={onlyFeedback} onChange={(e) => setOnlyFeedback(e.target.checked)} className="h-4 w-4 accent-primary" />
                    Solo con calificación o comentario
                </label>
            </div>

            {visible.length === 0 ? (
                <p className="rounded-lg border bg-card p-6 text-sm text-muted-foreground">
                    {clients.length === 0 ? "Aún no hay clientes con número de WhatsApp." : "Ningún cliente coincide con la búsqueda."}
                </p>
            ) : (
                <ul className="grid gap-4 md:grid-cols-2">
                    {visible.map((c) => (
                        <li key={c.phone}>
                            <article className="h-full rounded-lg border bg-card p-4 space-y-3 transition-all duration-300 hover:shadow-md hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:hover:translate-y-0">
                                <header className="flex flex-wrap items-start justify-between gap-2">
                                    <div>
                                        <h2 className="font-semibold text-lg">{c.name || "Sin nombre"}</h2>
                                        <a href={`https://wa.me/${c.phone.replace("+", "")}`} target="_blank" rel="noopener noreferrer" className="text-sm text-primary hover:underline">
                                            {c.phone}
                                        </a>
                                    </div>
                                    {c.averageRating !== null && (
                                        <div className="text-right">
                                            <Stars value={c.averageRating} label={`Promedio ${c.averageRating} de ${RATING_MAX}`} />
                                            <p className="text-xs text-muted-foreground">Promedio {c.averageRating}</p>
                                        </div>
                                    )}
                                </header>
                                <p className="text-sm text-muted-foreground">
                                    {c.visits} {c.visits === 1 ? "cita" : "citas"}{c.lastVisit ? ` · última el ${formatDate(c.lastVisit)}` : ""}
                                </p>
                                {c.feedback.length > 0 && (
                                    <ul className="space-y-2">
                                        {c.feedback.map((f) => (
                                            <li key={f.id} className="rounded-md bg-muted/50 p-3 text-sm space-y-1">
                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <span className="font-medium">{[f.service, f.stylist && `con ${f.stylist}`].filter(Boolean).join(" ")}</span>
                                                    <span className="text-xs text-muted-foreground">{formatDate(f.date)}</span>
                                                </div>
                                                {f.rating !== null
                                                    ? <Stars value={f.rating} label={`Calificó ${f.rating} de ${RATING_MAX}`} />
                                                    : <span className="text-xs text-muted-foreground">Sin calificación</span>}
                                                {f.comment && (
                                                    <p className="flex gap-2 whitespace-pre-line">
                                                        <MessageSquareText aria-hidden className="h-4 w-4 mt-0.5 shrink-0 text-muted-foreground" />
                                                        {f.comment}
                                                    </p>
                                                )}
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </article>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    )
}
