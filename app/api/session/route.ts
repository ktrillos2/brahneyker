import { NextResponse } from "next/server"
import { createSession, getSession } from "@/lib/auth"
import { checkCredentials } from "@/lib/login"
import { APP_VERSION } from "@/lib/version"

export const dynamic = "force-dynamic"

const noStore = { headers: { "Cache-Control": "no-store" } }

// GET: called by the open panel. Extends a valid session and tells the tab which version is deployed.
export async function GET() {
    const session = await getSession()
    if (!session?.userId) return NextResponse.json({ version: APP_VERSION }, { status: 401, ...noStore })
    const expiresAt = await createSession(session.userId)
    return NextResponse.json({ expiresAt, version: APP_VERSION }, noStore)
}

// POST { username, password }: logs in again from the dialog, without leaving the page the user is on.
export async function POST(req: Request) {
    if (!req.headers.get("content-type")?.startsWith("application/json")) {
        return NextResponse.json({ error: "Solicitud no válida" }, { status: 415, ...noStore })
    }
    const body = await req.json().catch(() => null)
    const result = await checkCredentials(body?.username, body?.password)
    if ("error" in result) return NextResponse.json({ error: result.error }, { status: 401, ...noStore })
    const expiresAt = await createSession(result.userId)
    return NextResponse.json({ expiresAt, version: APP_VERSION }, noStore)
}
