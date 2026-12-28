// What is being typed in the panel's forms, kept in this computer's localStorage so that closing the session,
// reloading or closing the page does not lose it. A draft is removed when it is saved or cancelled.
const PREFIX = "brahneyker:borrador:"

export function readDraft<T>(key: string): T | null {
    try {
        const raw = localStorage.getItem(PREFIX + key)
        return raw === null ? null : (JSON.parse(raw) as T)
    } catch {
        return null
    }
}

export function writeDraft(key: string, value: unknown) {
    try {
        localStorage.setItem(PREFIX + key, JSON.stringify(value))
    } catch {
        // Storage can be unavailable or full; the form still works from memory.
    }
}

export function clearDraft(key: string) {
    try {
        localStorage.removeItem(PREFIX + key)
    } catch {
        // Same as above
    }
}

// Keys start with the section they belong to: "citas", "inventario", "servicios:nombre"...
const SECTIONS: Record<string, { href: string; label: string }> = {
    citas: { href: "/admin/dashboard/citas", label: "Agenda de Citas" },
    inventario: { href: "/admin/dashboard/inventario", label: "Inventario" },
    servicios: { href: "/admin/dashboard/servicios", label: "Servicios" },
    empleadas: { href: "/admin/dashboard/empleadas", label: "Empleadas" },
    productos: { href: "/admin/dashboard/daily-invoices", label: "Facturación Diaria" },
}

// Sections with something left unsaved, to point them out after logging in again.
export function sectionsWithDrafts() {
    try {
        const found = new Map<string, string>()
        for (const key of Object.keys(localStorage)) {
            if (key.startsWith("brahneyker:ingresos-borrador:")) {
                const day = key.slice("brahneyker:ingresos-borrador:".length)
                found.set(`/admin/dashboard/ingresos?view=dia&date=${day}`, "Ingresos")
            }
            if (!key.startsWith(PREFIX)) continue
            const section = SECTIONS[key.slice(PREFIX.length).split(":")[0]]
            if (section) found.set(section.href, section.label)
        }
        return [...found].map(([href, label]) => ({ href, label }))
    } catch {
        return []
    }
}
