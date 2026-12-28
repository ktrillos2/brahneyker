"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Check, Pencil, Plus, Trash2, X } from "lucide-react"
import { toast } from "sonner"

import { createService, deleteService, updateService } from "@/app/actions/services"
import { ALLOWED_DURATIONS, DEFAULT_SERVICE_MINUTES, durationLabel } from "@/lib/agenda/reglas"
import { Button } from "@/components/ui/button"
import { useDraftedState } from "@/hooks/use-draft"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"

interface Service {
    id: string
    name: string
    durationMinutes: number
    active: boolean
}


function DurationSelect({ value, onChange, disabled, id }: { value: number; onChange: (v: number) => void; disabled?: boolean; id?: string }) {
    return (
        <select
            id={id}
            value={value}
            onChange={(e) => onChange(Number(e.target.value))}
            disabled={disabled}
            aria-label="Duración"
            className="h-9 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
            {ALLOWED_DURATIONS.map((d) => <option key={d} value={d}>{durationLabel(d)}</option>)}
        </select>
    )
}

export function ServicesManager({ services }: { services: Service[] }) {
    const router = useRouter()
    const [newName, setNewName] = useDraftedState("servicios:nombre", "")
    const [newDuration, setNewDuration] = useDraftedState<number>("servicios:duracion", DEFAULT_SERVICE_MINUTES)
    const [editing, setEditing] = useDraftedState<{ id: string; name: string; duration: number } | null>("servicios:editando", null)
    const [busy, setBusy] = useState(false)

    const run = async (action: () => Promise<{ error?: string; success?: boolean }>, successMessage?: string) => {
        setBusy(true)
        try {
            const result = await action()
            if (result?.error) {
                toast.error(result.error)
                return false
            }
            if (successMessage) toast.success(successMessage)
            router.refresh()
            return true
        } catch (error) {
            console.error(error)
            toast.error("Ocurrió un error inesperado")
            return false
        } finally {
            setBusy(false)
        }
    }

    const handleCreate = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!newName.trim()) {
            toast.error("Escribe el nombre del servicio")
            return
        }
        if (await run(() => createService(newName, newDuration), "Servicio agregado")) {
            setNewName("")
            setNewDuration(DEFAULT_SERVICE_MINUTES)
        }
    }

    const handleSave = async (service: Service) => {
        if (!editing) return
        if (await run(() => updateService(service.id, editing.name, editing.duration, service.active), "Servicio actualizado")) setEditing(null)
    }

    const handleDelete = async (service: Service) => {
        if (!confirm(`¿Eliminar el servicio ${service.name}? Las citas ya agendadas no cambian.`)) return
        await run(() => deleteService(service.id), "Servicio eliminado")
    }

    return (
        <section className="space-y-6 max-w-3xl animate-in fade-in slide-in-from-bottom-2 duration-500 motion-reduce:animate-none">
            <header>
                <h1 className="text-3xl font-bold tracking-tight">Servicios</h1>
                <p className="text-muted-foreground">
                    El bot de WhatsApp agenda solo los servicios activos, con la duración que tengan aquí.
                </p>
            </header>

            <form onSubmit={handleCreate} className="flex flex-col sm:flex-row gap-2">
                <label htmlFor="new-service" className="sr-only">Nombre del nuevo servicio</label>
                <Input
                    id="new-service"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Nombre del servicio, por ejemplo Uñas acrílicas"
                    disabled={busy}
                />
                <DurationSelect value={newDuration} onChange={setNewDuration} disabled={busy} />
                <Button type="submit" disabled={busy} className="transition-transform active:scale-95">
                    <Plus className="h-4 w-4 mr-1" /> {busy ? "Guardando..." : "Agregar"}
                </Button>
            </form>

            <ul className="border rounded-lg divide-y bg-card">
                {services.length === 0 && (
                    <li className="p-4 text-sm text-muted-foreground">
                        Aún no hay servicios. Mientras no haya ninguno activo, el bot no puede agendar citas.
                    </li>
                )}
                {services.map((service) => (
                    <li key={service.id} className="flex flex-wrap items-center gap-3 p-3 transition-colors hover:bg-muted/40">
                        {editing?.id === service.id ? (
                            <form
                                className="flex flex-1 flex-wrap gap-2"
                                onSubmit={(e) => {
                                    e.preventDefault()
                                    handleSave(service)
                                }}
                            >
                                <Input
                                    value={editing.name}
                                    onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                                    aria-label="Nombre del servicio"
                                    autoFocus
                                    disabled={busy}
                                    className="flex-1 min-w-40"
                                />
                                <DurationSelect value={editing.duration} onChange={(d) => setEditing({ ...editing, duration: d })} disabled={busy} />
                                <Button type="submit" size="icon" disabled={busy || !editing.name.trim()} aria-label="Guardar" title="Guardar">
                                    <Check className="h-4 w-4" />
                                </Button>
                                <Button type="button" size="icon" variant="outline" onClick={() => setEditing(null)} aria-label="Cancelar" title="Cancelar">
                                    <X className="h-4 w-4" />
                                </Button>
                            </form>
                        ) : (
                            <>
                                <div className="flex-1 min-w-40">
                                    <p className={`font-medium ${service.active ? "" : "text-muted-foreground line-through"}`}>{service.name}</p>
                                    <p className="text-sm text-muted-foreground">{durationLabel(service.durationMinutes)}</p>
                                </div>
                                <label className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <Switch
                                        checked={service.active}
                                        disabled={busy}
                                        onCheckedChange={(active) => run(() => updateService(service.id, service.name, service.durationMinutes, active))}
                                        aria-label={`${service.name} activo en el bot`}
                                    />
                                    {service.active ? "Activo" : "Inactivo"}
                                </label>
                                <button
                                    type="button"
                                    onClick={() => setEditing({ id: service.id, name: service.name, duration: service.durationMinutes })}
                                    className="p-2 rounded-lg transition-colors hover:bg-muted text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                                    aria-label={`Editar ${service.name}`}
                                    title="Editar"
                                >
                                    <Pencil className="h-4 w-4" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleDelete(service)}
                                    disabled={busy}
                                    className="p-2 rounded-lg transition-colors hover:bg-muted text-red-500 hover:text-red-700 focus-visible:ring-2 focus-visible:ring-ring"
                                    aria-label={`Eliminar ${service.name}`}
                                    title="Eliminar"
                                >
                                    <Trash2 className="h-4 w-4" />
                                </button>
                            </>
                        )}
                    </li>
                ))}
            </ul>

            <p className="text-sm text-muted-foreground">
                El bot ofrece horarios de lunes a sábado de 8:30 a.m. a 12:00 p.m. y de 2:00 p.m. a 8:00 p.m., y los domingos y festivos de 9:00 a.m. a 12:00 p.m. La cita debe terminar antes de cada cierre: en la mañana, un servicio de 2 h se puede agendar hasta las 10:00 a.m.
            </p>
        </section>
    )
}
