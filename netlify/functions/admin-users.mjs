
import {  admin } from "@netlify/identity";
import { getCurrentUser } from "./lib/current-user.mjs";
import { protectedAdminEmail, isProtectedAdmin } from "./lib/protected-admin.mjs";

export default async (req, context) => {

    // Solo permitimos consultas GET por ahora.
    if (req.method !== "GET") {
        return new Response(
            JSON.stringify({
                error: "Método no permitido."
            }),
            {
                status: 405,
                headers: {
                    "Content-Type": "application/json",
                    "Allow": "GET"
                }
            }
        );
    }

    try {
        // 1. Verificar que exista una sesión autenticada.
        const currentUser = await getCurrentUser();

        if (!currentUser) {
            return Response.json(
                { error: "Debes iniciar sesión." },
                { status: 401 }
            );
        }

        // 2. Verificar el rol administrativo en el servidor.
        const roles = Array.isArray(currentUser.roles)
            ? currentUser.roles
            : [];

        if (!roles.includes("admin")) {
            return Response.json(
                { error: "No tienes permisos para consultar usuarios." },
                { status: 403 }
            );
        }

        // 3. Consultar usuarios registrados en Netlify Identity.
        const users = await admin.listUsers();

        // 4. Devolver únicamente los datos que necesitamos.
        const protectedEmail = protectedAdminEmail();
        const safeUsers = users.map(user => ({
            id: user.id,
            protectedAdmin: isProtectedAdmin(user, protectedEmail),
            roleChangesEnabled: Boolean(protectedEmail),
            email: user.email || "",
            name:
                user.userMetadata?.full_name ||
                user.userMetadata?.name ||
                "",
            roles: Array.isArray(user.roles)
                ? user.roles
                : [],
            createdAt: user.createdAt || null,
            confirmedAt: user.confirmedAt || null,
            lastSignInAt: user.lastSignInAt || null
        }));

        return Response.json(
            {
                success: true,
                total: safeUsers.length,
                users: safeUsers
            },
            {
                status: 200,
                headers: {
                    "Cache-Control": "no-store"
                }
            }
        );

    } catch (error) {
        console.error(
            "Error consultando usuarios de Identity:",
            error
        );

        return Response.json(
            {
                error: "No fue posible consultar los usuarios."
            },
            { status: 500 }
        );
    }
};
