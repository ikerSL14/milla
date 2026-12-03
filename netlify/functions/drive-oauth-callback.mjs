
import { getGoogleDriveStore } from "./lib/google-drive-store.mjs";
import {
    encryptToken,
    decryptToken
} from "./lib/google-token-crypto.mjs";

function redirectToAdmin(request, status) {
    const url = new URL("/portal/admin/", request.url);
    url.searchParams.set("drive", status);

    return Response.redirect(url.toString(), 302);
}

export default async (request, context) => {
    try {
        if (request.method !== "GET") {
            return Response.json(
                { error: "Método no permitido." },
                { status: 405 }
            );
        }

        const url = new URL(request.url);

        if (url.searchParams.has("error")) {
            return redirectToAdmin(request, "cancelled");
        }

        const code = url.searchParams.get("code");
        const state = url.searchParams.get("state");

        if (!code || !state || !/^[a-f0-9]{64}$/.test(state)) {
            return redirectToAdmin(request, "invalid");
        }

        const clientId = process.env.GOOGLE_CLIENT_ID;
        const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
        const redirectUri = process.env.GOOGLE_REDIRECT_URI;
        const ownerEmail = (process.env.GOOGLE_DRIVE_OWNER_EMAIL || "")
            .trim()
            .toLowerCase();

        if (!clientId || !clientSecret || !redirectUri || !ownerEmail) {
            console.error("Falta configuración OAuth de Google.");
            return redirectToAdmin(request, "configuration-error");
        }

        const store = getGoogleDriveStore(context);
        const stateKey = `oauth-state/${state}`;

        const stateData = await store.get(stateKey, {
            type: "json",
            consistency: "strong"
        });

        if (
            !stateData ||
            !stateData.userId ||
            !stateData.expiresAt ||
            stateData.expiresAt < Date.now()
        ) {
            await store.delete(stateKey);
            return redirectToAdmin(request, "expired");
        }

        // Consumimos el estado antes del intercambio.
        await store.delete(stateKey);

        const tokenResponse = await fetch(
            "https://oauth2.googleapis.com/token",
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/x-www-form-urlencoded"
                },
                body: new URLSearchParams({
                    code,
                    client_id: clientId,
                    client_secret: clientSecret,
                    redirect_uri: redirectUri,
                    grant_type: "authorization_code"
                })
            }
        );

        const tokenData = await tokenResponse.json();

        if (!tokenResponse.ok || !tokenData.access_token) {
            console.error(
                "Error en intercambio OAuth:",
                tokenData.error || tokenResponse.status
            );

            return redirectToAdmin(request, "token-error");
        }

        const previousConnection = await store.get("connection", {
            type: "json",
            consistency: "strong"
        });

        const refreshToken =
            tokenData.refresh_token ||
            (
                previousConnection?.email?.trim().toLowerCase() === ownerEmail
                    ? decryptPreviousToken(previousConnection)
                    : null
            );

        if (!refreshToken) {
            console.error("Google no proporcionó un refresh token.");
            return redirectToAdmin(request, "refresh-token-missing");
        }

        const encryptedRefreshToken = encryptToken(refreshToken);

        await store.setJSON("connection", {
            connected: true,
            provider: "google",
            userId: stateData.userId,
            email: ownerEmail,
            ownerEmail,
            refreshToken: encryptedRefreshToken,
            accessToken: encryptToken(tokenData.access_token),
            accessTokenExpiresAt:
                Date.now() + (tokenData.expires_in * 1000),
            scope: tokenData.scope || "",
            connectedAt: new Date().toISOString()
        });

        console.log(
            "Google Drive conectado correctamente por:",
            stateData.email
        );

        return redirectToAdmin(request, "connected");

    } catch (error) {
        console.error(
            "Error en callback de Google Drive:",
            error.message
        );

        return redirectToAdmin(request, "error");
    }
};

function decryptPreviousToken(connection) {
    return decryptToken(connection.refreshToken);
}
