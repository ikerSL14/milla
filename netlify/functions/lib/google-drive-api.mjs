import { getGoogleDriveStore } from "./google-drive-store.mjs";
import { decryptToken, encryptToken } from "./google-token-crypto.mjs";

import { isVerifiedConnection, DRIVE_SCOPE } from "./google-drive-connection.mjs";

const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_DRIVE_API = "https://www.googleapis.com/drive/v3";
const TOKEN_REFRESH_MARGIN_MS = 60_000;

async function readConnection(context) {
    const store = getGoogleDriveStore(context);
    const entry = await store.getWithMetadata("connection", {
        type: "json",
        consistency: "strong"
    });

    const connection = entry?.data;
    if (!connection?.connected || !connection.refreshToken) {
        throw new Error("GOOGLE_DRIVE_NOT_CONNECTED");
    }

    const configuredOwner = (process.env.GOOGLE_DRIVE_OWNER_EMAIL || "")
        .trim()
        .toLowerCase();
    const savedOwner = (connection.ownerEmail || connection.email || "")
        .trim()
        .toLowerCase();

    if (!configuredOwner || !savedOwner || configuredOwner !== savedOwner) {
        throw new Error("GOOGLE_DRIVE_OWNER_MISMATCH");
    }

    if (!entry.etag || !isVerifiedConnection(connection)) throw new Error("GOOGLE_DRIVE_REAUTH_REQUIRED");
    return { store, connection, etag: entry.etag };
}

export async function getGoogleDriveAccessToken(context) {
    const { store, connection, etag } = await readConnection(context);
    const now = Date.now();

    if (
        connection.accessToken &&
        connection.accessTokenExpiresAt > now + TOKEN_REFRESH_MARGIN_MS
    ) {
        return decryptToken(connection.accessToken);
    }

    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

    if (!clientId || !clientSecret) {
        throw new Error("GOOGLE_OAUTH_CONFIGURATION_MISSING");
    }

    const refreshToken = decryptToken(connection.refreshToken);
    const tokenResponse = await fetch(GOOGLE_TOKEN_URL, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(8000),
        headers: {
            "Content-Type": "application/x-www-form-urlencoded"
        },
        body: new URLSearchParams({
            client_id: clientId,
            client_secret: clientSecret,
            refresh_token: refreshToken,
            grant_type: "refresh_token"
        })
    });

    const tokenData = await tokenResponse.json();

    if (!tokenResponse.ok || !tokenData.access_token) {
        console.error(
            "No se pudo renovar el token de Google Drive:",
            tokenResponse.status
        );
        throw new Error(
            tokenData.error === "invalid_grant"
                ? "GOOGLE_DRIVE_REAUTH_REQUIRED"
                : "GOOGLE_DRIVE_TOKEN_REFRESH_FAILED"
        );
    }

    const expiresIn = Number(tokenData.expires_in);
    if (!Number.isFinite(expiresIn) || expiresIn <= 0 || (tokenData.scope && !tokenData.scope.split(/\s+/).includes(DRIVE_SCOPE))) throw new Error("GOOGLE_DRIVE_REAUTH_REQUIRED");
    const accessToken = tokenData.access_token;

    const saved = await store.setJSON("connection", {
        ...connection,
        accessToken: encryptToken(accessToken),
        accessTokenExpiresAt: now + expiresIn * 1000,
        scope: tokenData.scope || connection.scope || "",
        ...(tokenData.refresh_token ? { refreshToken: encryptToken(tokenData.refresh_token) } : {})
    }, { onlyIfMatch: etag });
    if (!saved.modified) {
        // Otro proceso pudo renovar el mismo token. Usar solo la versión vigente de la misma conexión.
        const latest = await readConnection(context);
        if (latest.connection.connectionId === connection.connectionId && latest.connection.accessToken &&
            latest.connection.accessTokenExpiresAt > Date.now() + TOKEN_REFRESH_MARGIN_MS) {
            return decryptToken(latest.connection.accessToken);
        }
        throw new Error("GOOGLE_DRIVE_REAUTH_REQUIRED");
    }

    return accessToken;
}

export async function googleDriveRequest(context, path, options = {}) {
    const url = new URL(path.startsWith("https://") ? path : `${GOOGLE_DRIVE_API}${path}`);
    if (url.origin !== "https://www.googleapis.com" || !/^\/(?:upload\/)?drive\/v3\//.test(url.pathname)) throw new Error("GOOGLE_DRIVE_INVALID_URL");
    const accessToken = await getGoogleDriveAccessToken(context);

    const headers = new Headers(options.headers || {});
    headers.set("Authorization", `Bearer ${accessToken}`);

    const response = await fetch(url, {
        ...options,
        headers, redirect: "error"
    });

    if (!response.ok) {
        console.error("Google Drive API error:", {
            status: response.status
        });
        const error = new Error("GOOGLE_DRIVE_API_ERROR");
        error.status = response.status;
        throw error;
    }

    if (response.status === 204) return null;
    return response.json();
}
