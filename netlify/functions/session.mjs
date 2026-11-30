
import { getUser } from "@netlify/identity";

export default async (req, context) => {
    if (req.method !== "GET") {
        return new Response("Método no permitido", {
            status: 405,
            headers: {
                Allow: "GET"
            }
        });
    }

    try {
        const user = await getUser();

        if (!user) {
            return Response.json(
                { authenticated: false },
                { status: 401 }
            );
        }

        return Response.json({
            authenticated: true,
            user: {
                id: user.id,
                email: user.email,
                roles: user.roles || []
            }
        });

    } catch (error) {
        console.error("Error verificando sesión:", error);

        return Response.json(
            { error: "No fue posible verificar la sesión." },
            { status: 500 }
        );
    }
};
