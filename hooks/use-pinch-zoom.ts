"use client"

import { useEffect, useRef, useState } from "react"

const MIN_ZOOM = 0.4
const MAX_ZOOM = 1.6

const clamp = (value: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value))

// Two-finger pinch on the element scales its content (via CSS zoom) instead of the whole page.
// The chosen zoom is remembered per browser under `storageKey`.
export function usePinchZoom<T extends HTMLElement>(storageKey: string) {
    const ref = useRef<T>(null)
    const [zoom, setZoomState] = useState(1)
    const zoomRef = useRef(1)

    const setZoom = (value: number) => {
        const next = clamp(value)
        zoomRef.current = next
        setZoomState(next)
        try {
            localStorage.setItem(storageKey, String(next))
        } catch {
            // Storage unavailable: the zoom just isn't remembered.
        }
    }

    useEffect(() => {
        try {
            const saved = Number(localStorage.getItem(storageKey))
            if (saved) {
                zoomRef.current = clamp(saved)
                setZoomState(zoomRef.current)
            }
        } catch {
            // Keep the default zoom.
        }
    }, [storageKey])

    useEffect(() => {
        const el = ref.current
        if (!el) return
        let startDistance = 0
        let startZoom = 1

        const distance = (touches: TouchList) =>
            Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY)

        const onStart = (e: TouchEvent) => {
            if (e.touches.length === 2) {
                startDistance = distance(e.touches)
                startZoom = zoomRef.current
            }
        }
        const onMove = (e: TouchEvent) => {
            if (e.touches.length !== 2 || !startDistance) return
            // Stop the browser from zooming the whole page while pinching the agenda.
            e.preventDefault()
            const next = clamp(startZoom * (distance(e.touches) / startDistance))
            zoomRef.current = next
            setZoomState(next)
        }
        const onEnd = (e: TouchEvent) => {
            if (e.touches.length < 2 && startDistance) {
                startDistance = 0
                setZoom(zoomRef.current)
            }
        }
        // Safari fires its own gesture events for pinches.
        const onGesture = (e: Event) => e.preventDefault()

        el.addEventListener("touchstart", onStart, { passive: true })
        el.addEventListener("touchmove", onMove, { passive: false })
        el.addEventListener("touchend", onEnd)
        el.addEventListener("touchcancel", onEnd)
        el.addEventListener("gesturestart", onGesture)
        el.addEventListener("gesturechange", onGesture)
        return () => {
            el.removeEventListener("touchstart", onStart)
            el.removeEventListener("touchmove", onMove)
            el.removeEventListener("touchend", onEnd)
            el.removeEventListener("touchcancel", onEnd)
            el.removeEventListener("gesturestart", onGesture)
            el.removeEventListener("gesturechange", onGesture)
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    return { ref, zoom, setZoom }
}
