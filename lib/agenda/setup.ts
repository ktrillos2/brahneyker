import { db } from "@/lib/db"
import { sql } from "drizzle-orm"
import { DEFAULT_SERVICE_MINUTES } from "@/lib/agenda/reglas"

// New appointment columns of the WhatsApp agenda, added to the production table on first use
// (same approach as lib/employees.ts: the database predates them).
const APPOINTMENT_COLUMNS: Record<string, string> = {
    service_id: "text",
    source: "text",
    whatsapp_reminders: "integer DEFAULT 0 NOT NULL",
    client_confirmed_at: "text",
    confirmation_sent_at: "text",
    reminder_day_sent_at: "text",
    reminder_30_sent_at: "text",
    rating_sent_at: "text",
    cancel_reason: "text",
}

// Services the salon already offered in the old WhatsApp bot. They start at 2 hours until the owner sets each duration.
const STARTER_SERVICES = ["Acrílico", "Polygel", "Semipermanente", "Tradicional", "Pedicura"]

let ensured: Promise<void> | null = null

export function ensureAgendaSchema() {
    ensured ??= (async () => {
        await db.run(sql`CREATE TABLE IF NOT EXISTS services (
            id text PRIMARY KEY NOT NULL,
            name text NOT NULL UNIQUE,
            duration_minutes integer NOT NULL,
            active integer DEFAULT 1 NOT NULL,
            sort_order integer DEFAULT 0 NOT NULL,
            created_at text DEFAULT (CURRENT_TIMESTAMP)
        )`)
        // The starter services are added once per database, with a persistent marker: if the owner later deletes
        // every service, an empty catalog stays empty.
        await db.run(sql`CREATE TABLE IF NOT EXISTS agenda_settings (key text PRIMARY KEY NOT NULL, value text NOT NULL)`)
        const marker = await db.run(sql`INSERT OR IGNORE INTO agenda_settings (key, value) VALUES ('starter_services', ${new Date().toISOString()})`)
        if (marker.rowsAffected > 0) {
            const [{ total }] = await db.all<{ total: number }>(sql`SELECT count(*) AS total FROM services`)
            if (Number(total) === 0) {
                for (const [i, name] of STARTER_SERVICES.entries()) {
                    await db.run(sql`INSERT OR IGNORE INTO services (id, name, duration_minutes, sort_order) VALUES (${crypto.randomUUID()}, ${name}, ${DEFAULT_SERVICE_MINUTES}, ${i + 1})`)
                }
            }
        }
        await db.run(sql`CREATE TABLE IF NOT EXISTS employee_services (
            employee_id text NOT NULL,
            service_id text NOT NULL,
            PRIMARY KEY (employee_id, service_id)
        )`)
        await db.run(sql`CREATE TABLE IF NOT EXISTS client_feedback (
            id text PRIMARY KEY NOT NULL,
            appointment_id text NOT NULL UNIQUE,
            client_phone text NOT NULL,
            client_name text,
            rating integer,
            comment text,
            created_at text DEFAULT (CURRENT_TIMESTAMP),
            updated_at text DEFAULT (CURRENT_TIMESTAMP)
        )`)
        const columns = await db.all<{ name: string }>(sql`PRAGMA table_info(appointments)`)
        const existing = new Set(columns.map((c) => c.name))
        for (const [name, type] of Object.entries(APPOINTMENT_COLUMNS)) {
            if (existing.has(name)) continue
            try {
                await db.run(sql.raw(`ALTER TABLE appointments ADD COLUMN ${name} ${type}`))
            } catch (error) {
                // Another server instance may have added it at the same time.
                const message = `${error} ${error instanceof Error ? error.cause : ""}`
                if (!/duplicate column/i.test(message)) throw error
            }
        }
        await db.run(sql`CREATE INDEX IF NOT EXISTS appointments_client_phone_idx ON appointments (client_phone)`)
        await db.run(sql`CREATE INDEX IF NOT EXISTS appointments_date_idx ON appointments (date)`)
        await db.run(sql`CREATE INDEX IF NOT EXISTS client_feedback_phone_idx ON client_feedback (client_phone)`)
    })().catch((error) => {
        ensured = null
        throw error
    })
    return ensured
}
