
import { getUser } from "@netlify/identity";
import { getGoogleDriveStore } from "./lib/google-drive-store.mjs";

export default async (request, context) => {
    try {
        if (request.method !== "GET") {
            return Response.json(
                { error: "Método no permitido." },
                { status: 405 }
            );
        }

        // Verificamos la sesión del usuario.
        const user = await getUser();

        if (!user) {
            return Response.json(
                { error: "Debes iniciar sesión." },
                { status: 401 }
            );
        }

        // Solo administradores pueden consultar la conexión.
        if (!Array.isArray(user.roles) || !user.roles.includes("admin")) {
            return Response.json(
                { error: "No tienes permisos para consultar esta conexión." },
                { status: 403 }
            );
        }

        const store = getGoogleDriveStore(context);

        const connection = await store.get("connection", {
            type: "json",
            consistency: "strong"
        });

        if (!connection || !connection.connected) {
            return Response.json({
                success: true,
                connected: false
            });
        }

        // Solo devolvemos información no sensible.
        return Response.json({
            success: true,
            connected: true,
            provider: connection.provider,
            email: connection.email,
            connectedAt: connection.connectedAt,
            scope: connection.scope
        });

    } catch (error) {
        console.error(
            "Error consultando el estado de Google Drive:",
            error.message
        );

        return Response.json(
            { error: "No fue posible consultar el estado de Google Drive." },
            { status: 500 }
        );
    }
};
