import { randomBytes } from "node:crypto";
import { getUser, admin } from "@netlify/identity";
import { getGoogleDriveStore } from "./lib/google-drive-store.mjs";
import { encryptToken } from "./lib/google-token-crypto.mjs";
import { DRIVE_SCOPE, configuredOwner, normalizeEmail, isVerifiedConnection, oauthRedirect } from "./lib/google-drive-connection.mjs";

function redirectToAdmin(request, status) {
    const url = new URL("/portal/admin/", request.url);
    url.searchParams.set("drive", status);
    return new Response(null, { status: 302, headers: {
        Location: url.href, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer"
    } });
}

export default async (request, context) => {
    const redirect = status => redirectToAdmin(request, status);
    try {
        if (request.method !== "GET") return Response.json({ error: "Método no permitido." }, { status: 405 });
        const url = new URL(request.url);
        const state = url.searchParams.get("state");
        if (!state || !/^[a-f0-9]{64}$/.test(state)) return redirect("invalid");
        const clientId = process.env.GOOGLE_CLIENT_ID;
        const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
        const owner = configuredOwner();
        const redirectUri = oauthRedirect(request);
        if (!clientId || !clientSecret || !owner) return redirect("configuration-error");
        const user = await getUser();
        if (!user?.id || (!Array.isArray(user.roles) || !user.roles.includes("admin")) || normalizeEmail(user.email) !== owner) return redirect("session-mismatch");
        const liveUser = await admin.getUser(user.id);
        if (liveUser?.id !== user.id || (!Array.isArray(liveUser.roles) || !liveUser.roles.includes("admin")) || normalizeEmail(liveUser.email) !== owner) return redirect("session-mismatch");
        const store = getGoogleDriveStore(context);
        const key = `oauth-state/${state}`;
        const entry = await store.getWithMetadata(key, { type: "json", consistency: "strong" });
        const data = entry?.data;
        if (!entry?.etag || !data || data.consumed || !Number.isFinite(data.expiresAt) || data.expiresAt <= Date.now()) return redirect("expired");
        if (data.userId !== user.id || data.email !== owner || data.clientId !== clientId || data.redirectUri !== redirectUri || !/^[A-Za-z0-9_-]{43}$/.test(data.verifier || "")) return redirect("invalid");
        // Escritura condicional: una única solicitud puede consumir este estado.
        const claimed = await store.setJSON(key, { consumed: true, expiresAt: data.expiresAt }, { onlyIfMatch: entry.etag });
        if (!claimed.modified) return redirect("expired");
        await store.delete(key);
        if (url.searchParams.has("error")) return redirect("cancelled");
        const code = url.searchParams.get("code");
        if (!code || code.length > 4096) return redirect("invalid");
        const previous = await store.getWithMetadata("connection", { type: "json", consistency: "strong" });
        const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
            method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret,
                redirect_uri: redirectUri, grant_type: "authorization_code", code_verifier: data.verifier })
        });
        if (!tokenResponse.ok) return redirect("token-error");
        const tokens = await tokenResponse.json();
        const expires = Number(tokens.expires_in);
        if (typeof tokens.access_token !== "string" || !tokens.access_token || !Number.isFinite(expires) || expires <= 0 ||
            typeof tokens.scope !== "string" || !tokens.scope.split(/\s+/).includes(DRIVE_SCOPE)) return redirect("token-error");
        // UserInfo consultado directamente a Google con el token recién intercambiado, nunca datos del navegador.
        const infoResponse = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
            headers: { Authorization: `Bearer ${tokens.access_token}` }, redirect: "error", signal: AbortSignal.timeout(8000)
        });
        if (!infoResponse.ok) return redirect("identity-error");
        const info = await infoResponse.json();
        if (info.email_verified !== true || normalizeEmail(info.email) !== owner || typeof info.sub !== "string" || !info.sub) return redirect("owner-mismatch");
        // Nunca reutilizar refresh tokens de conexiones antiguas o de otra cuenta.
        if (typeof tokens.refresh_token !== "string" || !tokens.refresh_token) return redirect("refresh-token-missing");
        const old = previous?.data;
        const same = isVerifiedConnection(old) && old.googleSubject === info.sub;
        const connection = {
            connected: true, provider: "google", userId: user.id,
            email: owner, ownerEmail: owner, identityVerified: true, googleSubject: info.sub,
            oauthClientId: clientId, connectionId: randomBytes(16).toString("hex"),
            refreshToken: encryptToken(tokens.refresh_token), accessToken: encryptToken(tokens.access_token),
            accessTokenExpiresAt: Date.now() + expires * 1000, scope: tokens.scope, connectedAt: new Date().toISOString(),
            ...(same && old.rootFolderId ? { rootFolderId: old.rootFolderId, rootFolderName: old.rootFolderName || "MILLA_DOCUMENTOS", rootFolderCreatedAt: old.rootFolderCreatedAt || null } : {})
        };
        const saved = await store.setJSON("connection", connection, previous?.etag ? { onlyIfMatch: previous.etag } : { onlyIfNew: true });
        return redirect(saved.modified ? "connected" : "connection-changed");
    } catch {
        console.error("Error en callback de Google Drive.");
        return redirect("error");
    }
};
