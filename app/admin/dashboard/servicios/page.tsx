import type { Metadata } from "next"
import { getServices } from "@/app/actions/services"
import { ServicesManager } from "@/components/admin/services-manager"

export const dynamic = "force-dynamic"
export const metadata: Metadata = { title: "Servicios | Brahneyker", robots: { index: false, follow: false } }

export default async function ServiciosPage() {
    let services: Awaited<ReturnType<typeof getServices>>
    try {
        services = await getServices()
    } catch (error) {
        console.error("Load services error:", error)
        return (
            <section className="p-4 md:p-8 space-y-2">
                <h1 className="text-3xl font-bold tracking-tight">Servicios</h1>
                <p className="text-red-500">No se pudo cargar la lista de servicios. Intenta de nuevo en un momento.</p>
            </section>
        )
    }

    return (
        <div className="h-full flex-1 flex-col space-y-8 p-4 md:p-8 md:flex">
            <ServicesManager services={services} />
        </div>
    )
}
