"use client"

import { useEffect, useState } from "react"
import { todayInBogota } from "@/lib/dates"

// Today's date (YYYY-MM-DD, Bogotá) that keeps up with the clock while the page stays open for days.
export function useToday() {
    const [today, setToday] = useState(todayInBogota)

    useEffect(() => {
        const update = () => setToday(todayInBogota())
        update()
        const interval = setInterval(update, 60_000)
        window.addEventListener("focus", update)
        document.addEventListener("visibilitychange", update)
        return () => {
            clearInterval(interval)
            window.removeEventListener("focus", update)
            document.removeEventListener("visibilitychange", update)
        }
    }, [])

    return today
}
