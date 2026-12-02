import type { Metadata } from "next"
import { listClients } from "@/lib/agenda/clientes"
import { ClientsList } from "@/components/admin/clients-list"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Clientes | Brahneyker", robots: { index: false, follow: false } }

export default async function ClientesPage() {
    let clients: Awaited<ReturnType<typeof listClients>>
    try {
        clients = await listClients()
    } catch (error) {
        console.error("Load clients error:", error)
        return (
            <section className="p-4 md:p-8 space-y-2">
                <h1 className="text-3xl font-bold tracking-tight">Clientes</h1>
                <p className="text-red-500">No se pudo cargar la lista de clientes. Intenta de nuevo en un momento.</p>
            </section>
        )
    }

    return (
        <div className="h-full flex-1 flex-col p-4 md:p-8 md:flex">
            <ClientsList clients={clients} />
        </div>
    )
}
