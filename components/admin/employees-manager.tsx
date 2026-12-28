"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { ArrowDown, ArrowUp, Check, Pencil, Plus, Trash2, X } from "lucide-react"
import { toast } from "sonner"

import { createEmployee, deleteEmployee, moveEmployee, renameEmployee, setEmployeeInBot, setEmployeeServices } from "@/app/actions/employees"
import { Button } from "@/components/ui/button"
import { useDraftedState } from "@/hooks/use-draft"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"

interface Employee {
    id: string
    name: string
    inBot: boolean
}

interface Service {
    id: string
    name: string
    active: boolean
}

interface Assignment {
    employeeId: string
    serviceId: string
}

export function EmployeesManager({ employees, services, assignments }: { employees: Employee[]; services: Service[]; assignments: Assignment[] }) {
    const router = useRouter()
    const [newName, setNewName] = useDraftedState("empleadas:nombre", "")
    const [editingId, setEditingId] = useDraftedState<string | null>("empleadas:editando", null)
    const [editName, setEditName] = useDraftedState("empleadas:nombre-nuevo", "")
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
            toast.error("Escribe el nombre de la empleada")
            return
        }
        if (await run(() => createEmployee(newName), "Empleada agregada")) setNewName("")
    }

    const stopEditing = () => {
        setEditingId(null)
        setEditName("")
    }

    const handleRename = async (id: string) => {
        if (await run(() => renameEmployee(id, editName), "Nombre actualizado")) stopEditing()
    }

    // Only active services count, same as the bot: a deactivated service never hides an employee.
    const activeServices = services.filter((s) => s.active)
    const activeIds = new Set(activeServices.map((s) => s.id))
    // Local copy so quick successive clicks build on each other instead of on stale props.
    const [marks, setMarks] = useState(assignments)
    useEffect(() => setMarks(assignments), [assignments])
    const servicesOf = (employeeId: string) =>
        marks.filter((a) => a.employeeId === employeeId && activeIds.has(a.serviceId)).map((a) => a.serviceId)

    const toggleService = async (employee: Employee, serviceId: string) => {
        const current = servicesOf(employee.id)
        const next = current.includes(serviceId) ? current.filter((id) => id !== serviceId) : [...current, serviceId]
        const previous = marks
        setMarks([...marks.filter((a) => a.employeeId !== employee.id), ...next.map((id) => ({ employeeId: employee.id, serviceId: id }))])
        if (!(await run(() => setEmployeeServices(employee.id, next)))) setMarks(previous)
    }

    const handleDelete = async (employee: Employee) => {
        if (!confirm(`¿Eliminar a ${employee.name}? Sus servicios y citas anteriores se conservan.`)) return
        await run(() => deleteEmployee(employee.id), "Empleada eliminada")
    }

    return (
        <div className="space-y-6 max-w-2xl">
            <div>
                <h1 className="text-3xl font-bold tracking-tight">Empleadas</h1>
                <p className="text-muted-foreground">
                    Las empleadas aparecen en la agenda de citas, la facturación diaria, los ingresos y el bot de WhatsApp, en este orden.
                </p>
                <p className="text-muted-foreground mt-1">
                    Marca los servicios que hace cada una: el bot de WhatsApp solo ofrece sus horarios para esos servicios.
                    Si una empleada no debe aparecer en el bot, apaga &quot;Mostrar en el bot de WhatsApp&quot;.
                </p>
            </div>

            <form onSubmit={handleCreate} className="flex gap-2">
                <Input
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Nombre de la nueva empleada"
                    disabled={busy}
                />
                <Button type="submit" disabled={busy}>
                    <Plus className="h-4 w-4 mr-1" /> {busy ? "Guardando..." : "Agregar"}
                </Button>
            </form>

            <div className="border rounded-lg divide-y bg-card">
                {employees.length === 0 && (
                    <p className="p-4 text-sm text-muted-foreground">No hay empleadas registradas.</p>
                )}
                {employees.map((employee, index) => {
                    const marked = servicesOf(employee.id)
                    return (
                    <div key={employee.id} className="p-3 space-y-3">
                    <div className="flex items-center gap-3">
                        <div className="flex flex-col">
                            <button
                                type="button"
                                onClick={() => run(() => moveEmployee(employee.id, -1))}
                                disabled={busy || index === 0}
                                className="p-0.5 text-muted-foreground hover:text-foreground disabled:opacity-30"
                                title="Subir"
                            >
                                <ArrowUp className="h-4 w-4" />
                            </button>
                            <button
                                type="button"
                                onClick={() => run(() => moveEmployee(employee.id, 1))}
                                disabled={busy || index === employees.length - 1}
                                className="p-0.5 text-muted-foreground hover:text-foreground disabled:opacity-30"
                                title="Bajar"
                            >
                                <ArrowDown className="h-4 w-4" />
                            </button>
                        </div>

                        {editingId === employee.id ? (
                            <form
                                className="flex flex-1 gap-2"
                                onSubmit={(e) => {
                                    e.preventDefault()
                                    handleRename(employee.id)
                                }}
                            >
                                <Input value={editName} onChange={(e) => setEditName(e.target.value)} autoFocus disabled={busy} />
                                <Button type="submit" size="icon" disabled={busy || !editName.trim()} title="Guardar">
                                    <Check className="h-4 w-4" />
                                </Button>
                                <Button type="button" size="icon" variant="outline" onClick={stopEditing} title="Cancelar">
                                    <X className="h-4 w-4" />
                                </Button>
                            </form>
                        ) : (
                            <>
                                <span className="flex-1 font-medium">{employee.name}</span>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setEditingId(employee.id)
                                        setEditName(employee.name)
                                    }}
                                    className="p-2 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground"
                                    title="Cambiar nombre"
                                >
                                    <Pencil className="h-4 w-4" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleDelete(employee)}
                                    disabled={busy}
                                    className="p-2 rounded-lg hover:bg-muted text-red-500 hover:text-red-700"
                                    title="Eliminar"
                                >
                                    <Trash2 className="h-4 w-4" />
                                </button>
                            </>
                        )}
                    </div>
                    <label className="pl-8 flex items-center gap-2 text-sm">
                        <Switch
                            checked={employee.inBot}
                            disabled={busy}
                            onCheckedChange={(checked) => run(
                                () => setEmployeeInBot(employee.id, checked),
                                checked ? `${employee.name} aparece en el bot` : `${employee.name} ya no aparece en el bot`,
                            )}
                            aria-label={`Mostrar a ${employee.name} en el bot`}
                        />
                        <span>Mostrar en el bot de WhatsApp</span>
                    </label>
                    {!employee.inBot && (
                        <p className="pl-8 text-xs text-muted-foreground">
                            El bot no ofrece su agenda ni habla de ella. Sigue apareciendo en la agenda del panel.
                        </p>
                    )}
                    {employee.inBot && activeServices.length > 0 && (
                        <div className="pl-8 space-y-1.5">
                            <p className="text-xs text-muted-foreground">
                                {marked.length ? "Servicios que hace:" : "Sin servicios marcados: el bot la ofrece para todos."}
                            </p>
                            <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Servicios de ${employee.name}`}>
                                {activeServices.map((service) => {
                                    const on = marked.includes(service.id)
                                    return (
                                        <button
                                            key={service.id}
                                            type="button"
                                            aria-pressed={on}
                                            disabled={busy}
                                            onClick={() => toggleService(employee, service.id)}
                                            className={`min-h-9 rounded-full border px-3 text-xs transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100 disabled:opacity-60 ${on ? "bg-primary text-primary-foreground border-primary" : "bg-transparent text-muted-foreground hover:text-foreground hover:bg-muted"}`}
                                        >
                                            {on && <Check className="inline h-3 w-3 mr-1" aria-hidden="true" />}
                                            {service.name}
                                        </button>
                                    )
                                })}
                            </div>
                        </div>
                    )}
                    </div>
                    )
                })}
            </div>

            <div className="text-sm text-muted-foreground space-y-1">
                <p><strong>Cambiar nombre</strong> corrige el nombre de la misma persona: sus citas y servicios anteriores quedan con el nombre nuevo.</p>
                <p><strong>Eliminar</strong> la quita de la lista; sus servicios y citas anteriores se conservan con su nombre en los ingresos y facturas.</p>
            </div>
        </div>
    )
}
