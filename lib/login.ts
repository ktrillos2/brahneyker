import { db } from "@/lib/db"
import { users } from "@/lib/schema"
import { eq } from "drizzle-orm"
import { compare } from "bcryptjs"

// Checks the username and password; shared by the login page and the in-panel login dialog.
export async function checkCredentials(rawUsername: unknown, rawPassword: unknown): Promise<{ userId: string } | { error: string }> {
    const username = typeof rawUsername === "string" ? rawUsername.toLowerCase() : ""
    const password = typeof rawPassword === "string" ? rawPassword : ""
    if (!username || !password) return { error: "Todos los campos son obligatorios" }

    try {
        const user = await db.select().from(users).where(eq(users.username, username)).get()
        if (!user) return { error: "Usuario no encontrado" }
        if (!(await compare(password, user.password))) return { error: "Contraseña incorrecta" }
        return { userId: user.id }
    } catch (error) {
        console.error("Login error:", error)
        return { error: "Error interno del servidor" }
    }
}
