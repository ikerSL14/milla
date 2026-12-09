

import { getCurrentUser } from "./lib/current-user.mjs";
import { getGoogleDriveStore } from "./lib/google-drive-store.mjs";

import { isVerifiedConnection } from "./lib/google-drive-connection.mjs";

const json = (data, options = {}) => Response.json(data, { ...options, headers: { "Cache-Control": "no-store" } });

export default async (request, context) => {
    try {
        if (request.method !== "GET") {
            return json(
                { error: "Método no permitido." },
                { status: 405 }
            );
        }

        // Verificamos la sesión del usuario.
        const user = await getCurrentUser();

        if (!user) {
            return json(
                { error: "Debes iniciar sesión." },
                { status: 401 }
            );
        }

        // Solo administradores pueden consultar la conexión.
        if (!Array.isArray(user.roles) || !user.roles.includes("admin")) {
            return json(
                { error: "No tienes permisos para consultar esta conexión." },
                { status: 403 }
            );
        }

        const store = getGoogleDriveStore(context);

        const connection = await store.get("connection", {
            type: "json",
            consistency: "strong"
        });

        if (!isVerifiedConnection(connection)) {
            return json({
                success: true,
                connected: false,
                reauthorizationRequired: Boolean(connection?.connected)
            });
        }

        // Solo devolvemos información no sensible.
        return json({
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

        return json(
            { error: "No fue posible consultar el estado de Google Drive." },
            { status: 500 }
        );
    }
};
