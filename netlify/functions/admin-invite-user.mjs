import {
    
    getIdentityConfig,
    admin,
    verifyRequestOrigin
} from "@netlify/identity";
import { getCurrentUser } from "./lib/current-user.mjs";

export default async (req, context) => {

    if (req.method !== "POST") {
        return Response.json(
            { error: "Método no permitido." },
            {
                status: 405,
                headers: { Allow: "POST" }
            }
        );
    }

    try {
        // Protección de origen
        verifyRequestOrigin(req);

        // Verificar administrador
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
                { error: "No tienes permisos para invitar usuarios." },
                { status: 403 }
            );
        }

        // Leer solicitud
        let body;

        try {
            body = await req.json();
        } catch {
            return Response.json(
                { error: "Solicitud inválida." },
                { status: 400 }
            );
        }

        // Validar nombre
        const fullName = typeof body?.fullName === "string"
            ? body.fullName.trim().replace(/\s+/g, " ")
            : "";

        if (!fullName || fullName.length > 120) {
            return Response.json(
                { error: "Introduce un nombre válido de máximo 120 caracteres." },
                { status: 400 }
            );
        }

        // Validar correo
        const email = typeof body?.email === "string"
            ? body.email.trim().toLowerCase()
            : "";

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

        if (!email || !emailRegex.test(email)) {
            return Response.json(
                { error: "Introduce un correo electrónico válido." },
                { status: 400 }
            );
        }

        // Validar rol inicial
        const role = body?.role;

        if (!["admin", "member"].includes(role)) {
            return Response.json(
                { error: "Selecciona un rol válido." },
                { status: 400 }
            );
        }

        // Evitar duplicados
        const users = await admin.listUsers();

        const existingUser = users.find(user =>
            user.email?.toLowerCase() === email
        );

        if (existingUser) {
            return Response.json(
                {
                    error: "Este correo ya existe en el directorio de Identity."
                },
                { status: 409 }
            );
        }

        // Obtener configuración de Identity
        const identity = getIdentityConfig();

        if (!identity?.url || !identity?.token) {
            throw new Error(
                "No está disponible la configuración administrativa de Identity."
            );
        }

        // 1. Enviar invitación
        const inviteResponse = await fetch(
            `${identity.url.replace(/\/$/, "")}/invite`,
            {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${identity.token}`,
                    "Content-Type": "application/json",
                    Accept: "application/json"
                },
                body: JSON.stringify({ email })
            }
        );

        const inviteResult = await inviteResponse.json().catch(() => null);

        if (!inviteResponse.ok) {
            console.error(
                "Identity rechazó la invitación:",
                inviteResponse.status,
                inviteResult?.msg || inviteResult?.error || "Error desconocido"
            );

            return Response.json(
                {
                    error: "Netlify Identity no pudo enviar la invitación."
                },
                { status: inviteResponse.status }
            );
        }

        // 2. Localizar al usuario recién invitado
        // La respuesta de /invite puede incluir su ID.
        // Si no lo incluye, lo buscamos por correo.
        let invitedUser = null;

        try {
            const invitedUserId =
                inviteResult?.id ||
                inviteResult?.user?.id;

            if (invitedUserId) {
                invitedUser = await admin.getUser(invitedUserId);
            }

            if (!invitedUser) {
                const updatedUsers = await admin.listUsers();

                invitedUser = updatedUsers.find(user =>
                    user.email?.toLowerCase() === email
                );
            }

            if (!invitedUser) {
                throw new Error(
                    "No fue posible localizar la cuenta recién invitada."
                );
            }

            // 3. Guardar nombre y rol inicial
            const previousUserMetadata =
                invitedUser.userMetadata ||
                invitedUser.user_metadata ||
                {};

            const previousAppMetadata =
                invitedUser.appMetadata ||
                invitedUser.app_metadata ||
                {};

            await admin.updateUser(
                invitedUser.id,
                {
                    user_metadata: {
                        ...previousUserMetadata,
                        full_name: fullName
                    },
                    app_metadata: {
                        ...previousAppMetadata,
                        roles: [role]
                    }
                }
            );

        } catch (metadataError) {
            console.error(
                "La invitación se envió, pero no fue posible guardar los datos:",
                metadataError
            );

            return Response.json(
                {
                    success: false,
                    invitationSent: true,
                    error:
                        "La invitación fue enviada, pero no se pudieron guardar el nombre y el rol. Puedes completar la configuración desde el directorio de usuarios."
                },
                {
                    status: 500,
                    headers: {
                        "Cache-Control": "no-store"
                    }
                }
            );
        }

        // Confirmar operación completa
        return Response.json(
            {
                success: true,
                message: "Invitación y perfil inicial registrados correctamente.",
                user: {
                    id: invitedUser.id,
                    email,
                    fullName,
                    role
                },
                invitedAt: inviteResult?.invited_at || null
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
            "Error enviando invitación:",
            error
        );

        if (error.status === 403) {
            return Response.json(
                { error: "Solicitud rechazada por seguridad." },
                { status: 403 }
            );
        }

        return Response.json(
            { error: "No fue posible procesar la invitación." },
            { status: 500 }
        );
    }
};