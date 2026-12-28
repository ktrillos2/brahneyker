"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { RefreshCw } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { APP_VERSION } from "@/lib/version"

const RENEW_MS = 15 * 60_000
const TICK_MS = 30_000

// Keeps the panel usable when a tab stays open for days: extends the session while the tab is in view, asks to
// log in on top of the page (nothing typed is lost) if it did end, and offers to reload after a new deploy.
export function SessionKeeper() {
    const router = useRouter()
    const [expired, setExpired] = useState(false)
    const [outdated, setOutdated] = useState(false)
    const [username, setUsername] = useState("")
    const [password, setPassword] = useState("")
    const [error, setError] = useState("")
    const [sending, setSending] = useState(false)
    const lastCheck = useRef(0)
    const expiresAt = useRef<number | null>(null)

    const read = useCallback((data: { expiresAt?: number; version?: string } | null) => {
        if (data?.expiresAt) expiresAt.current = data.expiresAt
        if (APP_VERSION && data?.version && data.version !== APP_VERSION) setOutdated(true)
    }, [])

    const check = useCallback(async () => {
        lastCheck.current = Date.now()
        try {
            const res = await fetch("/api/session", { cache: "no-store" })
            read(await res.json().catch(() => null))
            if (res.ok) setExpired(false)
            else if (res.status === 401) setExpired(true)
        } catch {
            // No connection (for example, the computer just woke up): try again on the next tick.
            lastCheck.current = 0
        }
    }, [read])

    useEffect(() => {
        const tick = () => {
            if (document.visibilityState !== "visible") return
            // Known locally, so it also shows without waiting for the server.
            if (expiresAt.current && Date.now() >= expiresAt.current) setExpired(true)
            if (Date.now() - lastCheck.current >= RENEW_MS) check()
        }
        tick()
        const interval = setInterval(tick, TICK_MS)
        window.addEventListener("focus", tick)
        window.addEventListener("online", tick)
        window.addEventListener("pointerdown", tick)
        document.addEventListener("visibilitychange", tick)
        return () => {
            clearInterval(interval)
            window.removeEventListener("focus", tick)
            window.removeEventListener("online", tick)
            window.removeEventListener("pointerdown", tick)
            document.removeEventListener("visibilitychange", tick)
        }
    }, [check])

    const login = async (e: React.FormEvent) => {
        e.preventDefault()
        setSending(true)
        setError("")
        try {
            const res = await fetch("/api/session", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ username, password }),
            })
            const data = await res.json().catch(() => null)
            if (!res.ok) {
                setError(data?.error || "No se pudo iniciar sesión")
                return
            }
            lastCheck.current = Date.now()
            read(data)
            setExpired(false)
            setPassword("")
            toast.success("Listo, puedes seguir. Vuelve a guardar lo que estabas haciendo.")
            router.refresh()
        } catch {
            setError("Sin conexión a internet. Intenta de nuevo.")
        } finally {
            setSending(false)
        }
    }

    return (
        <>
            {outdated && (
                <div className="fixed inset-x-4 bottom-4 z-40 mx-auto flex max-w-xl flex-col gap-3 rounded-lg border border-primary bg-card p-3 text-sm shadow-lg sm:flex-row sm:items-center sm:justify-between">
                    <p>
                        <strong>La página se actualizó.</strong> Termina lo que estés haciendo y recárgala para que todo se guarde bien.
                    </p>
                    <Button size="sm" onClick={() => window.location.reload()}>
                        <RefreshCw className="h-4 w-4 mr-2" />
                        Recargar
                    </Button>
                </div>
            )}

            <Dialog open={expired}>
                <DialogContent showCloseButton={false} onEscapeKeyDown={(e) => e.preventDefault()} onInteractOutside={(e) => e.preventDefault()}>
                    <DialogHeader>
                        <DialogTitle>Tu sesión se cerró</DialogTitle>
                        <DialogDescription>
                            Entra de nuevo para seguir. Lo que estabas escribiendo sigue aquí.
                        </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={login} className="space-y-3">
                        <Input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Usuario" aria-label="Usuario" autoComplete="username" required />
                        <Input value={password} onChange={(e) => setPassword(e.target.value)} type="password" placeholder="Contraseña" aria-label="Contraseña" autoComplete="current-password" required />
                        {error && <p className="text-sm text-red-500">{error}</p>}
                        <Button type="submit" className="w-full" disabled={sending}>
                            {sending ? "Entrando..." : "Entrar"}
                        </Button>
                    </form>
                </DialogContent>
            </Dialog>
        </>
    )
}
