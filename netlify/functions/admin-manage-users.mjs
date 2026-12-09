
import {
    
    admin,
    verifyRequestOrigin
} from "@netlify/identity";
import { getCurrentUser } from "./lib/current-user.mjs";
import { protectedAdminEmail, isProtectedAdmin } from "./lib/protected-admin.mjs";

export default async (req, context) => {

    // Validar método HTTP
    if (req.method !== "PATCH") {
        return Response.json(
            { error: "Método no permitido." },
            {
                status: 405,
                headers: { Allow: "PATCH" }
            }
        );
    }

    try {

        // Protección contra solicitudes de otro origen
        await verifyRequestOrigin(req);

        // Verificar sesión administrativa
        const currentUser = await getCurrentUser();

        if (!currentUser) {
            return Response.json(
                { error: "Debes iniciar sesión." },
                { status: 401 }
            );
        }

        const currentRoles = Array.isArray(currentUser.roles)
            ? currentUser.roles
            : [];

        if (!currentRoles.includes("admin")) {
            return Response.json(
                { error: "No tienes permisos para realizar esta acción." },
                { status: 403 }
            );
        }

        // Validar datos recibidos
        let body;

        try {
            body = await req.json();
        } catch {
            return Response.json(
                { error: "El cuerpo de la solicitud no es válido." },
                { status: 400 }
            );
        }

        const { userId, role } = body || {};

        if (
            typeof userId !== "string" ||
            !userId.trim() ||
            !["admin", "member", "none"].includes(role)
        ) {
            return Response.json(
                { error: "Datos de usuario o rol inválidos." },
                { status: 400 }
            );
        }

        // Consultar usuario objetivo
        const protectedEmail = protectedAdminEmail();
        if (!protectedEmail) {
            return Response.json(
                { error: "Falta configurar la cuenta institucional protegida. Los cambios de rol están bloqueados." },
                { status: 503, headers: { "Cache-Control": "no-store" } }
            );
        }

        const targetUser = await admin.getUser(userId);
        if (!targetUser || targetUser.id !== userId || !targetUser.email) {
            return Response.json(
                { error: "No fue posible verificar la cuenta objetivo." },
                { status: 404, headers: { "Cache-Control": "no-store" } }
            );
        }

        // Ni siquiera otro administrador puede modificar el rol protegido.
        if (isProtectedAdmin(targetUser, protectedEmail)) {
            return Response.json(
                { error: "La cuenta institucional está protegida. Su rol solo puede administrarse desde Netlify por un responsable autorizado." },
                { status: 403, headers: { "Cache-Control": "no-store" } }
            );
        }

        const targetRoles = Array.isArray(targetUser.roles)
            ? targetUser.roles
            : [];

        // Evitar retirar el propio acceso administrativo
        if (
            targetUser.id === currentUser.id &&
            role !== "admin"
        ) {
            return Response.json(
                {
                    error: "No puedes retirar tu propio rol de administrador."
                },
                { status: 400 }
            );
        }

        // Evitar retirar al último administrador
        if (targetRoles.includes("admin") && role !== "admin") {

            const users = await admin.listUsers();

            const adminCount = users.filter(user =>
                Array.isArray(user.roles) &&
                user.roles.includes("admin")
            ).length;

            if (adminCount <= 1) {
                return Response.json(
                    {
                        error: "No puedes retirar el último administrador."
                    },
                    { status: 400 }
                );
            }
        }

        // Construir nuevos permisos
        const newRoles = role === "none" ? [] : [role];

        // Actualizar app_metadata conservando los demás datos
        const updatedUser = await admin.updateUser(
            userId,
            {
                app_metadata: {
                    ...(targetUser.appMetadata || {}),
                    roles: newRoles
                }
            }
        );

        // Confirmar operación
        return Response.json(
            {
                success: true,
                message: "Permisos actualizados correctamente.",
                user: {
                    id: updatedUser.id,
                    email: updatedUser.email || "",
                    roles: updatedUser.roles || []
                }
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
            "Error gestionando permisos:",
            error
        );

        // Error de validación de origen
        if (error.status === 403) {
            return Response.json(
                { error: "Solicitud rechazada por seguridad." },
                { status: 403 }
            );
        }

        return Response.json(
            { error: "No fue posible actualizar los permisos." },
            { status: 500 }
        );
    }
};
