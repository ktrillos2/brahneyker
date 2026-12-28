import { SignJWT, jwtVerify } from "jose"
import { cookies, headers } from "next/headers"
import { redirect } from "next/navigation"

// How long a session lasts without use. The open panel extends it (see components/admin/session-keeper.tsx).
const SESSION_SECONDS = 7 * 24 * 60 * 60

const key = new TextEncoder().encode(process.env.JWT_SECRET || "complex-secret-key-change-this")

export async function encrypt(payload: any) {
    return await new SignJWT(payload)
        .setProtectedHeader({ alg: "HS256" })
        .setIssuedAt()
        .setExpirationTime(`${SESSION_SECONDS}s`)
        .sign(key)
}

export async function decrypt(input: string): Promise<any> {
    try {
        const { payload } = await jwtVerify(input, key, {
            algorithms: ["HS256"],
        })
        return payload
    } catch (error) {
        return null
    }
}

export async function createSession(userId: string) {
    const expires = new Date(Date.now() + SESSION_SECONDS * 1000)
    const session = await encrypt({ userId, expires })

    const cookieStore = await cookies()
    cookieStore.set("session", session, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        expires,
        sameSite: "lax",
        path: "/",
    })
    return expires.getTime()
}

export async function getSession() {
    const cookieStore = await cookies()
    const session = cookieStore.get("session")?.value
    if (!session) return null
    return await decrypt(session)
}

export async function logout() {
    const cookieStore = await cookies()
    cookieStore.delete("session")
}

export async function verifySession() {
    const session = await getSession()
    if (!session?.userId) {
        // A redirect in the middle of a save would take the user to the login page and lose what they typed:
        // the action fails instead, and the panel asks to log in on top of the page.
        if ((await headers()).has("next-action")) throw new Error("La sesión se cerró")
        redirect("/admin")
    }
    return { isAuth: true, userId: session.userId }
}
