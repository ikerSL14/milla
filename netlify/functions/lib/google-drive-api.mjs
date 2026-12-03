import { getGoogleDriveStore } from "./google-drive-store.mjs";
import { decryptToken, encryptToken } from "./google-token-crypto.mjs";

const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_DRIVE_API = "https://www.googleapis.com/drive/v3";
const TOKEN_REFRESH_MARGIN_MS = 60_000;

async function readConnection(context) {
    const store = getGoogleDriveStore(context);
    const connection = await store.get("connection", {
        type: "json",
        consistency: "strong"
    });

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

    return { store, connection };
}

export async function getGoogleDriveAccessToken(context) {
    const { store, connection } = await readConnection(context);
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
            tokenData.error || tokenResponse.status
        );
        throw new Error(
            tokenData.error === "invalid_grant"
                ? "GOOGLE_DRIVE_REAUTH_REQUIRED"
                : "GOOGLE_DRIVE_TOKEN_REFRESH_FAILED"
        );
    }

    const expiresIn = Number(tokenData.expires_in) || 3600;
    const accessToken = tokenData.access_token;

    await store.setJSON("connection", {
        ...connection,
        accessToken: encryptToken(accessToken),
        accessTokenExpiresAt: now + expiresIn * 1000,
        scope: tokenData.scope || connection.scope || ""
    });

    return accessToken;
}

export async function googleDriveRequest(context, path, options = {}) {
    const accessToken = await getGoogleDriveAccessToken(context);
    const url = path.startsWith("https://")
        ? path
        : `${GOOGLE_DRIVE_API}${path}`;

    const headers = new Headers(options.headers || {});
    headers.set("Authorization", `Bearer ${accessToken}`);

    const response = await fetch(url, {
        ...options,
        headers
    });

    if (!response.ok) {
        const errorBody = await response.json().catch(() => ({}));
        console.error("Google Drive API error:", {
            status: response.status,
            message: errorBody?.error?.message || "Sin detalle"
        });
        const error = new Error("GOOGLE_DRIVE_API_ERROR");
        error.status = response.status;
        throw error;
    }

    if (response.status === 204) return null;
    return response.json();
}
