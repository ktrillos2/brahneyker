"use client"

import { useEffect, useRef, useState } from "react"
import { clearDraft, readDraft, writeDraft } from "@/lib/drafts"

// Keeps a form's content in this computer while it has unsaved changes. `value` is null when there is nothing
// to keep (form closed, saved, cancelled or untouched). `restore` receives what was left from the last visit.
export function useFormDraft<T>(key: string, value: T | null, restore: (saved: T) => void) {
    const [ready, setReady] = useState(false)
    const restoreRef = useRef(restore)
    restoreRef.current = restore

    useEffect(() => {
        const saved = readDraft<T>(key)
        if (saved !== null) restoreRef.current(saved)
        setReady(true)
    }, [key])

    const serialized = value === null ? null : JSON.stringify(value)
    useEffect(() => {
        if (!ready) return
        if (serialized === null) clearDraft(key)
        else writeDraft(key, JSON.parse(serialized))
    }, [key, ready, serialized])
}

// useState for a single field that survives leaving the page.
export function useDraftedState<T>(key: string, initial: T) {
    const [value, setValue] = useState<T>(initial)
    const untouched = JSON.stringify(value) === JSON.stringify(initial)
    useFormDraft<T>(key, untouched ? null : value, setValue)
    return [value, setValue] as const
}
