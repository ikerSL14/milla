

import { getCurrentUser } from "./lib/current-user.mjs";

export default async (req, context) => {
    if (req.method !== "GET") {
        return new Response("Método no permitido", {
            status: 405,
            headers: {
                Allow: "GET", "Cache-Control": "no-store"
            }
        });
    }

    try {
        const user = await getCurrentUser();

        if (!user) {
            return Response.json(
                { authenticated: false },
                { status: 401, headers: { "Cache-Control": "no-store" } }
            );
        }

        return Response.json({
            authenticated: true,
            user: {
                id: user.id,
                email: user.email,
                roles: user.roles || []
            }
        }, { headers: { "Cache-Control": "no-store" } });

    } catch (error) {
        console.error("Error verificando sesión:", error);

        return Response.json(
            { error: "No fue posible verificar la sesión." },
            { status: 500, headers: { "Cache-Control": "no-store" } }
        );
    }
};
