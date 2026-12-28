"use client"

import type React from "react"
import { useState, useEffect, useRef } from "react"
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  X,
  Trash2,
} from "lucide-react"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { getAppointments, createAppointment, updateAppointment, deleteAppointment } from "../../../actions/appointments"
import { getEmployees } from "../../../actions/employees"
import { getServices } from "../../../actions/services"
import { durationLabel, feetServiceOf, ZONES, zoneOf, type Zone } from "@/lib/agenda/reglas"
import { usePinchZoom } from "@/hooks/use-pinch-zoom"
import { useToday } from "@/hooks/use-today"
import { useFormDraft } from "@/hooks/use-draft"

// Stylist names come from the Empleadas section
export type StylistName = string

interface Appointment {
  id: string
  date: string
  time: string
  duration: number
  details: string
  stylist: StylistName
  status: "pendiente" | "confirmada" | "completada" | "cancelada"
  serviceId?: string | null
  clientName?: string | null
  clientPhone?: string | null
  serviceType?: string | null
  serviceDetail?: string | null
}

// What the calendar cell shows: the client's name first, then the service (or the free-text details).
const appointmentLines = (apt: Appointment) => {
  const service = apt.serviceDetail || apt.serviceType
  const client = apt.clientName?.trim()
  return { client, rest: service || apt.details }
}

interface ServiceOption {
  id: string
  name: string
  durationMinutes: number
}

const DURATION_PRESETS = [60, 90, 120, 180]

// Generate time slots from 08:00 to 19:00 (1 hour intervals)
const timeSlots = [
  "08:00", "09:00", "10:00", "11:00", "12:00", "13:00",
  "14:00", "15:00", "16:00", "17:00", "18:00", "19:00"
]

// Generate 15-minute intervals for the modal
const generateTimeSlots = (startHour: number, endHour: number, intervalMinutes: number) => {
  const slots = []
  for (let hour = startHour; hour <= endHour; hour++) {
    for (let minute = 0; minute < 60; minute += intervalMinutes) {
      if (hour === endHour && minute > 0) break
      const time = `${hour.toString().padStart(2, "0")}:${minute.toString().padStart(2, "0")}`
      slots.push(time)
    }
  }
  return slots
}

const modalTimeSlots = generateTimeSlots(8, 20, 15) // the afternoon shift closes at 8:00 p.m.

// Only the visible week is loaded, and refreshed while the tab is in front.
const REFRESH_MS = 60_000
const localDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
const weekRange = (start: Date) => {
  const end = new Date(start)
  end.setDate(start.getDate() + 6)
  return { from: localDate(start), to: localDate(end) }
}

// Every appointment uses the salon's gold; a cancelled one is only dimmed.
const appointmentStyle = (status: Appointment["status"]) =>
  `text-primary border border-l-4 border-primary/80 ${status === "cancelada" ? "opacity-50" : ""}`

const formatTime = (time: string) => {
  const [hours, minutes] = time.split(":").map(Number)
  const ampm = hours >= 12 ? "PM" : "AM"
  const formattedHours = hours % 12 || 12
  return `${formattedHours}:${minutes.toString().padStart(2, "0")} ${ampm}`
}

const timeToMinutes = (time: string) => {
  const [hours, minutes] = time.split(":").map(Number)
  return hours * 60 + minutes
}

// Opening hours shown in the agenda (first slot start to last slot end)
const AGENDA_START = timeToMinutes(timeSlots[0])
const AGENDA_END = timeToMinutes(timeSlots[timeSlots.length - 1]) + 60

const appointmentToForm = (appointment: Appointment, services: ServiceOption[]) => ({
  date: appointment.date,
  time: appointment.time,
  duration: appointment.duration || 60,
  details: appointment.details,
  stylist: appointment.stylist as StylistName,
  serviceId: appointment.serviceId || "",
  zone: (zoneOf(appointment.serviceDetail, appointment.serviceType) || "") as Zone | "",
  feetServiceId: services.find((s) => s.name === feetServiceOf(appointment.serviceDetail))?.id || "",
  clientName: appointment.clientName || "",
  clientPhone: appointment.clientPhone || "",
})

type AppointmentForm = ReturnType<typeof appointmentToForm>

// `opened` is the form as it was when opened, to know what the user changed
interface AppointmentDraft {
  editing: Appointment | null
  form: AppointmentForm
  opened: AppointmentForm
}

export default function CitasPage() {
  const [appointments, setAppointments] = useState<Appointment[]>([])
  const [stylists, setStylists] = useState<string[]>([])
  const agendaZoom = usePinchZoom<HTMLDivElement>("brahneyker:agenda-zoom")

  // Zoom at which a whole week (the grid's minimum width) fits the screen width
  const fitWeek = () => {
    const box = agendaZoom.ref.current?.querySelector<HTMLElement>(".overflow-x-auto")
    if (!box) return
    const gridWidth = window.innerWidth < 640 ? 600 : 800
    agendaZoom.setZoom(Math.min(1, box.clientWidth / gridWidth))
  }
  const [services, setServices] = useState<ServiceOption[]>([])

  useEffect(() => {
    getEmployees(true)
      .then((list) => setStylists(list.map((e) => e.name)))
      .catch((error) => console.error("Error fetching employees:", error))
    getServices(true)
      .then((list) => setServices(list))
      .catch((error) => console.error("Error fetching services:", error))
  }, [])

  // Start of the current week view (Monday)
  const [weekStart, setWeekStart] = useState(() => {
    const d = new Date()
    const day = d.getDay()
    const diff = d.getDate() - (day === 0 ? 6 : day - 1)
    return new Date(d.setDate(diff))
  })

  const [now, setNow] = useState<Date | null>(null)

  useEffect(() => {
    setNow(new Date())

    // Update weekStart to match client local time
    const d = new Date()
    d.setHours(0, 0, 0, 0)
    const day = d.getDay()
    const diff = d.getDate() - (day === 0 ? 6 : day - 1)
    setWeekStart(new Date(d.setDate(diff)))
  }, [])

  const [showModal, setShowModal] = useState(false)
  const [editingAppointment, setEditingAppointment] = useState<Appointment | null>(null)
  const [notification, setNotification] = useState<{ message: string; type: "success" | "error" } | null>(null)

  const [formData, setFormData] = useState({
    date: "",
    time: "",
    duration: 60,
    details: "",
    stylist: "" as StylistName,
    serviceId: "",
    zone: "" as Zone | "",
    // With zone "ambos": a different service for the feet ("" = the same as the hands)
    feetServiceId: "",
    clientName: "",
    clientPhone: "",
  })

  // Duration of the chosen service(s): hands and feet with different services take both times
  const bookingDuration = (serviceId: string, zone: Zone | "", feetServiceId: string) => {
    const main = services.find((s) => s.id === serviceId)
    const feet = zone === "ambos" && feetServiceId !== serviceId ? services.find((s) => s.id === feetServiceId) : undefined
    return main ? main.durationMinutes + (feet?.durationMinutes ?? 0) : undefined
  }

  const range = weekRange(weekStart)
  const rangeRef = useRef(range)
  rangeRef.current = range

  const fetchAppointments = async () => {
    const { from, to } = rangeRef.current
    try {
      const data = await getAppointments(from, to)
      // Ignore an answer for a week the user already left.
      if (rangeRef.current.from === from) setAppointments(data as Appointment[])
    } catch (error) {
      console.error("Error fetching appointments:", error)
    }
  }

  useEffect(() => {
    fetchAppointments()
  }, [range.from])

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") fetchAppointments()
    }
    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") fetchAppointments()
    }, REFRESH_MS)

    document.addEventListener("visibilitychange", handleVisibilityChange)

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange)
      clearInterval(intervalId)
    }
  }, [])

  // The form may pick a day outside the loaded week: load that day's bookings for its checks.
  const formDateOutside = !!formData.date && (formData.date < range.from || formData.date > range.to)
  const [formDayAppointments, setFormDayAppointments] = useState<Appointment[]>([])
  useEffect(() => {
    if (!showModal || !formDateOutside) return
    let active = true
    setFormDayAppointments([])
    getAppointments(formData.date, formData.date)
      .then((data) => { if (active) setFormDayAppointments(data as Appointment[]) })
      .catch((error) => console.error("Error fetching appointments:", error))
    return () => { active = false }
  }, [showModal, formDateOutside, formData.date])
  const formBookings = formDateOutside ? formDayAppointments : appointments

  // Left open overnight: move the "today" mark and, if the current week was on screen, follow to the new one
  // (not while the form is open).
  const today = useToday()
  const lastToday = useRef(today)
  useEffect(() => {
    setNow(new Date())
    if (showModal || lastToday.current === today) return
    const previous = lastToday.current
    lastToday.current = today
    const { from, to } = rangeRef.current
    if (previous >= from && previous <= to && today > to) goToToday()
  }, [today, showModal])

  const showNotification = (message: string, type: "success" | "error") => {
    setNotification({ message, type })
    setTimeout(() => setNotification(null), 3000)
  }

  // An appointment being written survives closing the session or the page: the form opens again as it was.
  const [openedForm, setOpenedForm] = useState<AppointmentForm | null>(null)
  const unsaved = showModal && openedForm !== null && JSON.stringify(formData) !== JSON.stringify(openedForm)
  useFormDraft<AppointmentDraft>(
    "citas",
    unsaved ? { editing: editingAppointment, form: formData, opened: openedForm } : null,
    ({ editing, form, opened }) => {
      setEditingAppointment(editing)
      setFormData(form)
      setOpenedForm(opened)
      setShowModal(true)
      showNotification("Recuperamos la cita que estabas escribiendo", "success")
      if (!editing) return
      // The appointment may have changed since: keep its current data and put back only what the user typed.
      Promise.all([getAppointments(editing.date, editing.date), getServices(true)])
        .then(([data, currentServices]) => {
          const current = (data as Appointment[]).find((a) => a.id === editing.id)
          if (!current) {
            showNotification("Esta cita cambió de fecha o se eliminó. Revísala antes de guardar.", "error")
            return
          }
          const base = appointmentToForm(current, currentServices)
          setEditingAppointment(current)
          setOpenedForm(base)
          setFormData((typed) => Object.fromEntries(
            Object.entries(base).map(([field, value]) => {
              const key = field as keyof AppointmentForm
              return [key, typed[key] !== opened[key] ? typed[key] : value]
            }),
          ) as AppointmentForm)
        })
        .catch((error) => console.error("Error refreshing the appointment:", error))
    },
  )

  // Navigation
  // ... (navigation functions remain same)

  const navigateWeek = (direction: number) => {
    const newStart = new Date(weekStart)
    newStart.setDate(weekStart.getDate() + (direction * 7))
    setWeekStart(newStart)
  }

  const goToToday = () => {
    const d = new Date()
    d.setHours(0, 0, 0, 0)
    const day = d.getDay()
    const diff = d.getDate() - (day === 0 ? 6 : day - 1)
    setWeekStart(new Date(d.setDate(diff)))
  }

  const getWeekDays = () => {
    const days = []
    const current = new Date(weekStart)
    for (let i = 0; i < 7; i++) {
      days.push(new Date(current))
      current.setDate(current.getDate() + 1)
    }
    return days
  }

  const weekDays = getWeekDays()
  const weekDayNames = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"]


  const handleOpenModal = (
    date?: Date,
    time?: string,
    stylist?: StylistName,
    appointment?: Appointment
  ) => {
    if (appointment) {
      setEditingAppointment(appointment)
      setFormData(appointmentToForm(appointment, services))
      setOpenedForm(appointmentToForm(appointment, services))
    } else {
      setEditingAppointment(null)
      // Use local date for both scenarios to avoid UTC shifts
      const targetDate = date || new Date()
      const year = targetDate.getFullYear()
      const month = String(targetDate.getMonth() + 1).padStart(2, '0')
      const day = String(targetDate.getDate()).padStart(2, '0')
      const formattedDate = `${year}-${month}-${day}`

      const blank: AppointmentForm = {
        date: formattedDate,
        time: time || "",
        duration: 60,
        details: "",
        stylist: stylist || stylists[0] || "",
        serviceId: "",
        zone: "",
        feetServiceId: "",
        clientName: "",
        clientPhone: "",
      }
      setFormData(blank)
      setOpenedForm(blank)
    }
    setShowModal(true)
  }

  const handleCloseModal = () => {
    setShowModal(false)
    setEditingAppointment(null)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!formData.stylist) {
      showNotification("Selecciona una especialista.", "error")
      return
    }

    // Check availability
    const isOccupied = formBookings.some(
      (a) =>
        a.status !== "cancelada" &&
        a.date === formData.date &&
        a.stylist === formData.stylist &&
        a.time === formData.time &&
        (editingAppointment ? a.id !== editingAppointment.id : true)
    )

    if (isOccupied) {
      showNotification("Ya existe una cita en ese horario para este estilista.", "error")
      return
    }

    try {
      if (editingAppointment) {
        const result = await updateAppointment(editingAppointment.id, formData)
        if (result.error) {
          showNotification(result.error, "error")
          return
        }
        showNotification("Cita actualizada", "success")
      } else {
        const result = await createAppointment(formData)
        if (result.error) {
          showNotification(result.error, "error")
          return
        }
        showNotification("Cita agendada", "success")
      }
      setShowModal(false)
      fetchAppointments()
    } catch (error) {
      showNotification("No se guardó la cita. Lo que escribiste sigue aquí: intenta de nuevo.", "error")
    }
  }

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    if (window.confirm("¿Estás seguro de eliminar esta cita?")) {
      try {
        const result = await deleteAppointment(id)
        if (result.error) {
          showNotification(result.error, "error")
          return
        }
        showNotification("Cita eliminada", "success")
        fetchAppointments()
        setShowModal(false)
        setEditingAppointment(null)
      } catch (error) {
        showNotification("No se eliminó la cita. Intenta de nuevo.", "error")
      }
    }
  }

  // ... rest of headers/handlers mostly identical, just remove localStorage calls

  return (
    <div className="space-y-6">
      {/* Notification */}
      {notification && (
        <div className={`fixed top-4 right-4 z-50 px-6 py-3 rounded-lg shadow-lg ${notification.type === "success" ? "bg-green-500/90 text-white" : "bg-red-500/90 text-white"
          }`}>
          {notification.message}
        </div>
      )}

      {/* Header Controls */}
      <div className="flex flex-col sm:flex-row gap-4 justify-between items-center bg-card border border-border p-4 rounded-xl">
        <div className="flex items-center gap-4">
          <h2 className="text-xl font-semibold capitalize">
            {weekStart.toLocaleDateString('es-CO', { month: 'long', year: 'numeric' })}
          </h2>
          <div className="flex gap-1">
            <button onClick={() => navigateWeek(-1)} className="p-2 hover:bg-muted rounded-lg border border-border">
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button onClick={goToToday} className="px-4 py-2 hover:bg-muted rounded-lg border border-border text-sm font-medium">
              Hoy
            </button>
            <button onClick={() => navigateWeek(1)} className="p-2 hover:bg-muted rounded-lg border border-border">
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>
        </div>
        <button
          onClick={() => handleOpenModal()}
          className="w-full sm:w-auto bg-primary hover:bg-primary/90 text-primary-foreground font-semibold px-4 py-2.5 rounded-lg flex items-center justify-center gap-2"
        >
          <Plus className="w-5 h-5" />
          Nueva Cita
        </button>
      </div>

      {/* Zoom controls: pinch the agenda with two fingers, or use these buttons */}
      <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
        <p className="text-muted-foreground sm:hidden">Pellizca la agenda para acercar o alejar.</p>
        <div className="flex gap-2 ml-auto shrink-0">
          <button onClick={fitWeek} className="px-2.5 py-1.5 rounded-lg border border-border hover:bg-muted whitespace-nowrap">
            Ver semana
          </button>
          {agendaZoom.zoom !== 1 && (
            <button onClick={() => agendaZoom.setZoom(1)} className="px-2.5 py-1.5 rounded-lg border border-border hover:bg-muted whitespace-nowrap">
              Normal
            </button>
          )}
        </div>
      </div>

      <div ref={agendaZoom.ref} className="space-y-12">
        {stylists.map((stylist) => (
          <div key={stylist} className="space-y-4">
            <div className="flex items-center gap-3">
              <div className="h-8 w-1 bg-primary rounded-full"></div>
              <h3 className="text-xl font-bold text-foreground">{stylist}</h3>
            </div>

            {/* Calendar Grid: scrolls only sideways (vertical swipes move the page); the time column and the
                stylist's name stay fixed on the left. */}
            <div className="bg-card border border-border rounded-xl overflow-x-auto overflow-y-hidden">
              <div className="min-w-[600px] sm:min-w-[800px]" style={{ zoom: agendaZoom.zoom }}>
                {/* Header Row (Days) */}
                <div className="grid grid-cols-[44px_repeat(7,minmax(0,1fr))] sm:grid-cols-[80px_repeat(7,minmax(0,1fr))] border-b border-border bg-card z-20 rounded-t-xl">
                  {/* Corner: whose calendar this is */}
                  <div className="sticky left-0 z-[21] bg-card rounded-tl-xl p-0.5 sm:p-3 border-r border-border flex items-center justify-center">
                    <span className="text-[8px] sm:text-xs font-bold text-primary text-center leading-tight break-words min-w-0" title={stylist}>{stylist}</span>
                  </div>
                  {weekDays.map((date, i) => {
                    const isToday = now ? now.toDateString() === date.toDateString() : false
                    return (
                      <div key={i} className={`p-1.5 sm:p-3 text-center border-r border-border last:border-r-0 ${isToday ? 'bg-primary/10' : ''}`}>
                        <div className="text-[10px] sm:text-xs text-muted-foreground uppercase font-medium">{weekDayNames[i]}</div>
                        <div className={`text-base sm:text-lg font-bold leading-tight ${isToday ? 'text-primary' : ''}`}>{date.getDate()}</div>
                      </div>
                    )
                  })}
                </div>

                {/* Time Slots Rows */}
                <div className="divide-y divide-border">
                  {timeSlots.map((time) => (
                    <div key={time} className="grid grid-cols-[44px_repeat(7,minmax(0,1fr))] sm:grid-cols-[80px_repeat(7,minmax(0,1fr))] hover:bg-muted/10 transition-colors">
                      {/* Time Label */}
                      <div className="sticky left-0 z-[15] bg-card p-0.5 sm:p-1 text-[9px] sm:text-sm leading-tight text-center text-foreground font-bold border-r border-border flex items-center justify-center">
                        {formatTime(time)}
                      </div>
                      {/* Days Cells */}
                      {weekDays.map((date, i) => {
                        const year = date.getFullYear()
                        const month = String(date.getMonth() + 1).padStart(2, '0')
                        const day = String(date.getDate()).padStart(2, '0')
                        const dateStr = `${year}-${month}-${day}`

                        const currentSlotStart = timeToMinutes(time)
                        const currentSlotEnd = currentSlotStart + 60

                        // Appointments drawn from this cell: each one is a single block placed in the cell where
                        // it starts (or the first cell, for one that starts before opening time).
                        const slotAppointments = appointments.filter(a => {
                          if (a.date !== dateStr || a.stylist !== stylist) return false
                          const start = Math.max(timeToMinutes(a.time), AGENDA_START)
                          const end = Math.min(timeToMinutes(a.time) + (a.duration || 60), AGENDA_END)
                          return start < end && start >= currentSlotStart && start < currentSlotEnd
                        })

                        const isToday = now ? now.toDateString() === date.toDateString() : false

                        return (
                          <div
                            key={i}
                            className={`relative min-h-[70px] sm:min-h-[60px] border-r border-border last:border-r-0 group ${isToday ? 'bg-primary/5' : ''}`}
                          >
                            {slotAppointments.map(apt => {
                              const start = Math.max(timeToMinutes(apt.time), AGENDA_START)
                              const end = Math.min(timeToMinutes(apt.time) + (apt.duration || 60), AGENDA_END)
                              // One block spanning the whole appointment. Percentages are of this cell's height;
                              // each row boundary it crosses adds the 1px row border. A 2px gap at each end
                              // separates back-to-back appointments.
                              const top = ((start - currentSlotStart) / 60) * 100
                              const height = ((end - start) / 60) * 100
                              const rowBorders = Math.max(0, Math.ceil((end - currentSlotEnd) / 60))
                              const lines = appointmentLines(apt)
                              // Short appointments show fewer lines so nothing is cut in half at the bottom.
                              const minutes = end - start
                              const nameClamp = minutes <= 60 ? "line-clamp-2 sm:line-clamp-none sm:truncate" : "line-clamp-3"
                              const restClamp = minutes <= 60 ? "truncate" : lines.client ? "line-clamp-4" : "line-clamp-6"

                              return (
                                <div
                                  key={apt.id}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    handleOpenModal(undefined, undefined, undefined, apt)
                                  }}
                                  className={`absolute left-0.5 right-0.5 sm:left-1 sm:right-1 z-10 cursor-pointer rounded-lg overflow-hidden bg-card hover:brightness-110 transition ${appointmentStyle(apt.status)} ${minutes <= 30 ? 'flex flex-col justify-center' : ''}`}
                                  style={{
                                    top: `calc(${top}% + 2px)`,
                                    height: `calc(${height}% + ${rowBorders}px - 4px)`,
                                  }}
                                >
                                  {/* Gold tint over a solid background, so the grid lines never show through */}
                                  <div className="absolute inset-0 bg-primary/15 pointer-events-none" />
                                  {minutes <= 30 ? (
                                    // Half-hour appointments: time and name on a single line
                                    <div className="relative px-1 sm:px-1.5 text-[10px] sm:text-[11px] leading-tight truncate">
                                      <span className="opacity-75">{formatTime(apt.time)}</span>{" "}
                                      <span className="font-bold">{lines.client || lines.rest}</span>
                                    </div>
                                  ) : (
                                    <div className="relative px-1 sm:px-1.5 py-0.5 sm:py-1 leading-tight whitespace-normal break-words">
                                      <div className="text-[10px] sm:text-[11px] opacity-75">{formatTime(apt.time)}</div>
                                      {lines.client && <div className={`text-[11px] sm:text-sm font-bold ${nameClamp}`}>{lines.client}</div>}
                                      <div className={`text-[11px] sm:text-xs font-medium opacity-90 ${lines.client ? restClamp : nameClamp}`}>
                                        {lines.rest}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              )
                            })}

                            {/* Add Button - Visible on hover, behind appointments */}
                            <button
                              onClick={() => handleOpenModal(date, time, stylist)}
                              className="absolute inset-0 w-full h-full opacity-0 group-hover:opacity-100 flex items-center justify-center hover:bg-primary/10 transition-all z-0"
                            >
                              <Plus className="w-4 h-4 text-primary" />
                            </button>
                          </div>
                        )
                      })}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl w-full max-w-md max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-card border-b border-border px-6 py-4 flex items-center justify-between">
              <h2 className="text-xl font-semibold text-foreground">
                {editingAppointment ? "Editar Cita" : "Nueva Cita"}
              </h2>
              <button onClick={handleCloseModal} className="p-2 rounded-lg hover:bg-muted transition-colors">
                <X className="w-5 h-5 text-muted-foreground" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              {/* Stylist */}
              <div>
                <label className="text-sm font-medium text-foreground mb-2 block">Usuario / Especialista *</label>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {(stylists.includes(formData.stylist) || !formData.stylist ? stylists : [...stylists, formData.stylist]).map(s => (
                    <button
                      type="button"
                      key={s}
                      onClick={() => setFormData({ ...formData, stylist: s })}
                      className={`py-2 px-1 text-center rounded-lg border font-medium text-xs sm:text-sm transition-all truncate ${formData.stylist === s
                        ? 'bg-primary text-primary-foreground border-primary shadow-xs'
                        : 'bg-card text-foreground border-border hover:bg-muted'
                        }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>

              {/* Date & Time */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-sm font-medium text-foreground mb-2 block">Fecha *</label>
                  <input
                    type="date"
                    value={formData.date}
                    onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                    className="w-full bg-input border border-border rounded-lg py-2.5 px-4 text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                    required
                  />
                </div>

                <div>
                  <label className="text-sm font-medium text-foreground mb-2 block">Hora *</label>
                  <select
                    value={formData.time}
                    onChange={(e) => setFormData({ ...formData, time: e.target.value })}
                    className="w-full bg-input border border-border rounded-lg py-2.5 px-4 text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                    required
                  >
                    <option value="">Seleccionar hora</option>
                    {modalTimeSlots.map((time) => {
                      // Check overlap
                      // Convert specific slot time to minutes
                      const slotStart = timeToMinutes(time)
                      const slotEnd = slotStart + 15 // Check just the start time availability (or implicit 15m slot?)
                      // Actually, we should check if THIS start time + intended duration conflicts. 
                      // But here we're just disabling start times that are INSIDE an existing appointment.

                      const isOccupied = formBookings.some((a) => {
                        // Skip if editing the same appointment
                        if (editingAppointment && a.id === editingAppointment.id) return false
                        if (a.status === "cancelada") return false

                        // Skip other days/stylists
                        if (a.date !== formData.date || a.stylist !== formData.stylist) return false

                        const aptStart = timeToMinutes(a.time)
                        const aptEnd = aptStart + (a.duration || 60)

                        // Check if this specific start time is inside another appointment
                        // Usage: Is the SlotStart inside [aptStart, aptEnd)?
                        return slotStart >= aptStart && slotStart < aptEnd
                      })

                      return (
                        <option key={time} value={time} disabled={isOccupied} className={isOccupied ? "text-red-400" : ""}>
                          {formatTime(time)} {isOccupied ? "(Ocupado)" : ""}
                        </option>
                      )
                    })}
                  </select>
                </div>
              </div>

              {/* Duration */}
              <div>
                <label className="text-sm font-medium text-foreground mb-2 block">Duración</label>
                <div className="flex gap-2">
                  {[...new Set([...DURATION_PRESETS, formData.duration])].sort((a, b) => a - b).map((dur) => (
                    <button
                      key={dur}
                      type="button"
                      onClick={() => setFormData({ ...formData, duration: dur })}
                      className={`flex-1 py-2 rounded-lg border text-sm font-medium transition-colors ${formData.duration === dur
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-card text-foreground border-border hover:bg-muted"
                        }`}
                    >
                      {durationLabel(dur)}
                    </button>
                  ))}
                </div>
              </div>



              {/* Service: sets the duration from the Servicios section */}
              <div>
                <label htmlFor="appointment-service" className="text-sm font-medium text-foreground mb-2 block">{formData.zone === "pies" ? "Servicio para pies" : formData.zone ? "Servicio para manos" : "Servicio"}</label>
                <select
                  id="appointment-service"
                  value={formData.serviceId}
                  onChange={(e) => {
                    const duration = bookingDuration(e.target.value, formData.zone, formData.feetServiceId)
                    setFormData({ ...formData, serviceId: e.target.value, ...(duration ? { duration } : {}) })
                  }}
                  className="w-full bg-input border border-border rounded-lg py-2.5 px-4 text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  <option value="">Sin servicio definido</option>
                  {services.map((s) => (
                    <option key={s.id} value={s.id}>{s.name} ({durationLabel(s.durationMinutes)})</option>
                  ))}
                </select>
              </div>

              {/* Zone: the service can be for the hands, the feet or both */}
              {formData.serviceId && (
                <div>
                  <label className="text-sm font-medium text-foreground mb-2 block">Manos o pies</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {([["", "Sin especificar"], ...Object.entries(ZONES)] as [Zone | "", string][]).map(([zone, label]) => (
                      <button
                        type="button"
                        key={zone || "none"}
                        onClick={() => {
                          const duration = bookingDuration(formData.serviceId, zone, formData.feetServiceId)
                          setFormData({ ...formData, zone, ...(duration ? { duration } : {}) })
                        }}
                        className={`py-2 px-1 text-center rounded-lg border text-xs sm:text-sm font-medium transition-colors ${formData.zone === zone
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-card text-foreground border-border hover:bg-muted"
                          }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Hands and feet can have different services, e.g. Polygel on the hands and Tradicional on the feet */}
              {formData.serviceId && formData.zone === "ambos" && (
                <div>
                  <label htmlFor="appointment-feet-service" className="text-sm font-medium text-foreground mb-2 block">Servicio para pies</label>
                  <select
                    id="appointment-feet-service"
                    value={formData.feetServiceId}
                    onChange={(e) => {
                      const duration = bookingDuration(formData.serviceId, formData.zone, e.target.value)
                      setFormData({ ...formData, feetServiceId: e.target.value, ...(duration ? { duration } : {}) })
                    }}
                    className="w-full bg-input border border-border rounded-lg py-2.5 px-4 text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                  >
                    <option value="">El mismo de manos ({services.find((s) => s.id === formData.serviceId)?.name})</option>
                    {services.filter((s) => s.id !== formData.serviceId).map((s) => (
                      <option key={s.id} value={s.id}>{s.name} ({durationLabel(s.durationMinutes)})</option>
                    ))}
                  </select>
                </div>
              )}

              {/* Client: with a WhatsApp number the client gets the confirmation and reminders */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="appointment-client" className="text-sm font-medium text-foreground mb-2 block">Clienta</label>
                  <input
                    id="appointment-client"
                    value={formData.clientName}
                    onChange={(e) => setFormData({ ...formData, clientName: e.target.value })}
                    maxLength={120}
                    className="w-full bg-input border border-border rounded-lg py-2.5 px-4 text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                    placeholder="Nombre"
                  />
                </div>
                <div>
                  <label htmlFor="appointment-phone" className="text-sm font-medium text-foreground mb-2 block">WhatsApp</label>
                  <input
                    id="appointment-phone"
                    type="tel"
                    inputMode="tel"
                    value={formData.clientPhone}
                    onChange={(e) => setFormData({ ...formData, clientPhone: e.target.value })}
                    maxLength={20}
                    className="w-full bg-input border border-border rounded-lg py-2.5 px-4 text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                    placeholder="3001234567"
                  />
                  <p className="mt-1 text-xs text-muted-foreground">Recibe la confirmación y los recordatorios por WhatsApp.</p>
                </div>
              </div>


              {/* Details */}
              <div>
                <label className="text-sm font-medium text-foreground mb-2 block">Detalles Adicionales</label>
                <textarea
                  value={formData.details}
                  onChange={(e) => setFormData({ ...formData, details: e.target.value })}
                  rows={3}
                  className="w-full bg-input border border-border rounded-lg py-2.5 px-4 text-foreground focus:outline-none focus:ring-2 focus:ring-primary resize-none"
                  placeholder="Notas adicionales..."
                  required={false}
                />
              </div>

              {/* Action Buttons */}
              <div className="flex gap-3 pt-4">
                {editingAppointment && (
                  <button
                    type="button"
                    onClick={(e) => handleDelete(editingAppointment.id, e as unknown as React.MouseEvent)}
                    className="bg-red-500/10 hover:bg-red-500/20 text-red-500 font-semibold px-4 rounded-lg transition-colors border border-red-500/20"
                  >
                    <Trash2 className="w-5 h-5" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleCloseModal}
                  className="flex-1 bg-muted hover:bg-muted/80 text-foreground font-semibold py-3 rounded-lg transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 bg-primary hover:bg-primary/90 text-primary-foreground font-semibold py-3 rounded-lg transition-colors"
                >
                  {editingAppointment ? "Guardar Cambios" : "Agendar Cita"}
                </button>
              </div>
            </form>
          </div>
        </div >
      )
      }
    </div >
  )
}

