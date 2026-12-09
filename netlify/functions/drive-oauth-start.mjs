
import { randomBytes, createHash } from "node:crypto";
import { getUser, admin, verifyRequestOrigin } from "@netlify/identity";
import { getGoogleDriveStore } from "./lib/google-drive-store.mjs";

import { DRIVE_SCOPE, oauthRedirect } from "./lib/google-drive-connection.mjs";

const OAUTH_SCOPE = `openid email ${DRIVE_SCOPE}`;
const STATE_TTL_MS = 10 * 60 * 1000;

export default async (request, context) => {
    try {
        if (request.method !== "POST") {
            return Response.json(
                { error: "Método no permitido." },
                { status: 405 }
            );
        }

        await verifyRequestOrigin(request);

        const user = await getUser();

        if (!user) {
            return Response.json(
                { error: "Debes iniciar sesión." },
                { status: 401 }
            );
        }

        if (!Array.isArray(user.roles) || !user.roles.includes("admin")) {
            return Response.json(
                { error: "No tienes permisos para conectar Google Drive." },
                { status: 403 }
            );
        }

        // La conexión pertenece a una única cuenta responsable.
        // Esta variable se configura en Netlify y no se expone al navegador.
        const ownerEmail = (process.env.GOOGLE_DRIVE_OWNER_EMAIL || "")
            .trim()
            .toLowerCase();

        if (!ownerEmail) {
            return Response.json(
                { error: "Falta configurar GOOGLE_DRIVE_OWNER_EMAIL en Netlify." },
                { status: 500 }
            );
        }

        if ((user.email || "").trim().toLowerCase() !== ownerEmail) {
            return Response.json(
                { error: "Solo la cuenta responsable puede autorizar o renovar el Drive central." },
                { status: 403 }
            );
        }

        const liveUser = await admin.getUser(user.id);
        if (!liveUser || liveUser.id !== user.id || !Array.isArray(liveUser.roles) ||
            !liveUser.roles.includes("admin") || (liveUser.email || "").trim().toLowerCase() !== ownerEmail) {
            return Response.json({ error: "La cuenta responsable debe tener permisos administrativos vigentes." }, { status: 403 });
        }
        const clientId = process.env.GOOGLE_CLIENT_ID;
        const redirectUri = oauthRedirect(request);

        if (!clientId || !redirectUri) {
            return Response.json(
                { error: "Falta configurar las credenciales de Google en Netlify." },
                { status: 500 }
            );
        }

        const state = randomBytes(32).toString("hex");
        const expiresAt = Date.now() + STATE_TTL_MS;
        const verifier = randomBytes(32).toString("base64url");
        const challenge = createHash("sha256").update(verifier).digest("base64url");

        const store = getGoogleDriveStore(context);

        const result = await store.set(
            `oauth-state/${state}`,
            JSON.stringify({
                userId: user.id,
                email: ownerEmail,
                verifier,
                clientId,
                redirectUri,
                expiresAt
            }),
            { onlyIfNew: true }
        );

        if (!result.modified) {
            throw new Error("No se pudo generar un estado OAuth único.");
        }

        const googleUrl = new URL(
            "https://accounts.google.com/o/oauth2/v2/auth"
        );

        googleUrl.search = new URLSearchParams({
            client_id: clientId,
            redirect_uri: redirectUri,
            response_type: "code",
            scope: OAUTH_SCOPE,
            access_type: "offline",
            prompt: "consent select_account",
            login_hint: ownerEmail,
            code_challenge: challenge,
            code_challenge_method: "S256",
            state
        }).toString();

        return Response.json({
            success: true,
            authorizationUrl: googleUrl.toString()
        }, { headers: { "Cache-Control": "no-store" } });

    } catch (error) {
        console.error(
            "Error al iniciar OAuth de Google Drive:",
            "OAUTH_START_FAILED"
        );

        return Response.json(
            {
                error: error.status === 403
                    ? "Solicitud no autorizada."
                    : "No fue posible iniciar la conexión con Google Drive."
            },
            {
                status: error.status === 403 ? 403 : 500
            }
        );
    }
};
