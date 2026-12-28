"use server"

import { checkCredentials } from "@/lib/login"
import { createSession, logout } from "@/lib/auth"
import { redirect } from "next/navigation"

export async function loginAction(formData: FormData) {
    const result = await checkCredentials(formData.get("username"), formData.get("password"))
    if ("error" in result) return { error: result.error }

    await createSession(result.userId)
    redirect("/admin/dashboard/inventario")
}

export async function logoutAction() {
    await logout()
    redirect("/admin/login")
}
