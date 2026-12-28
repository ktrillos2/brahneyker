"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { format, parseISO } from "date-fns"
import { es } from "date-fns/locale"
import { CalendarClock } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { useToday } from "@/hooks/use-today"

interface DayNoticeProps {
    date: string
    // Unsaved work on screen: never move away from it on our own
    busy: boolean
    hrefFor: (date: string) => string
}

// A page left open overnight stays on the day it was opened, so what is recorded next would go to the wrong
// day. When the day changes this moves to the new one, or warns if there is unsaved work.
export function DayNotice({ date, busy, hrefFor }: DayNoticeProps) {
    const router = useRouter()
    const today = useToday()
    const lastToday = useRef(today)
    // Shown only after mount: the server and the computer may disagree on the date.
    const [mounted, setMounted] = useState(false)
    useEffect(() => setMounted(true), [])

    useEffect(() => {
        if (lastToday.current === today) return
        const wasOnToday = date === lastToday.current
        lastToday.current = today
        if (wasOnToday && !busy) {
            router.replace(hrefFor(today))
            toast.info("Empezó un nuevo día: ya estás en la fecha de hoy")
        }
        // Only the change of day matters; `busy` and `date` are read at that moment.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [today])

    if (!mounted || date >= today) return null

    return (
        <div className="flex flex-col gap-3 rounded-lg border border-primary/40 bg-primary/10 p-3 text-sm sm:flex-row sm:items-center sm:justify-between">
            <p className="flex items-center gap-2">
                <CalendarClock className="h-5 w-5 shrink-0 text-primary" />
                <span>
                    Estás viendo el <strong>{format(parseISO(date), "EEEE d 'de' MMMM", { locale: es })}</strong>, no el día de hoy.
                    Lo que anotes aquí queda en esa fecha.
                </span>
            </p>
            <Button size="sm" variant="outline" onClick={() => router.push(hrefFor(today))}>
                Ir a hoy
            </Button>
        </div>
    )
}
