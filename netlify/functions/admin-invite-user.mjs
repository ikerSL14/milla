
import {
    getUser,
    getIdentityConfig,
    admin,
    verifyRequestOrigin
} from "@netlify/identity";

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
        const currentUser = await getUser();

        if (!currentUser) {
            return Response.json(
                { error: "Debes iniciar sesión." },
                { status: 401 }
            );
        }

        const roles = Array.isArray(currentUser.roles)
            ? currentUser.roles
            : [];

        if (!roles.includes("admin")) {
            return Response.json(
                { error: "No tienes permisos para invitar usuarios." },
                { status: 403 }
            );
        }

        // Validar correo
        let body;

        try {
            body = await req.json();
        } catch {
            return Response.json(
                { error: "Solicitud inválida." },
                { status: 400 }
            );
        }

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

        // Evitar invitar una cuenta ya registrada o invitada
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

        // Obtener configuración administrativa de Identity
        const identity = getIdentityConfig();

        if (!identity?.url || !identity?.token) {
            throw new Error(
                "No está disponible la configuración administrativa de Identity."
            );
        }

        // Enviar invitación a Netlify Identity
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

        return Response.json(
            {
                success: true,
                message: "Invitación enviada correctamente.",
                email,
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
            { error: "No fue posible enviar la invitación." },
            { status: 500 }
        );
    }
};
