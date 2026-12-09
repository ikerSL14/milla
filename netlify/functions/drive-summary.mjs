import {  verifyRequestOrigin } from "@netlify/identity";
import { getCurrentUser } from "./lib/current-user.mjs";
import { getGoogleDriveStore } from "./lib/google-drive-store.mjs";
import { googleDriveRequest } from "./lib/google-drive-api.mjs";

const FOLDER = "application/vnd.google-apps.folder";
const SHORTCUT = "application/vnd.google-apps.shortcut";
const MAX_DEPTH = 40;
const MAX_PAGES = 80;
const BATCH_SIZE = 20;
const TIME_BUDGET_MS = 18_000;
const isId = value => typeof value === "string" && /^[a-zA-Z0-9_-]{1,256}$/.test(value);
const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const fail = (error, status) => json({ success: false, error }, status);

// Solo metadatos de descendientes reales de la raíz. No sigue atajos ni descarga contenido.
export async function countDocuments(context, rootId, deadline = Date.now() + TIME_BUDGET_MS) {
    const seen = new Set([rootId]);
    let parents = [rootId];
    let count = 0;
    let pages = 0;
    for (let depth = 0; parents.length; depth++) {
        if (depth > MAX_DEPTH) throw new Error("SUMMARY_LIMIT");
        const next = [];
        for (let offset = 0; offset < parents.length; offset += BATCH_SIZE) {
            const batch = parents.slice(offset, offset + BATCH_SIZE);
            const allowed = new Set(batch);
            const tokens = new Set();
            let token = null;
            do {
                const remaining = deadline - Date.now();
                if (++pages > MAX_PAGES || remaining <= 0) throw new Error("SUMMARY_LIMIT");
                const query = new URLSearchParams({
                    q: `trashed = false and (${batch.map(id => `'${id}' in parents`).join(" or ")})`,
                    fields: "nextPageToken,incompleteSearch,files(id,mimeType,parents,trashed)",
                    pageSize: "100",
                    spaces: "drive",
                    corpora: "user"
                });
                if (token) query.set("pageToken", token);
                const result = await googleDriveRequest(context, `/files?${query}`, { signal: AbortSignal.timeout(remaining) });
                if (!Array.isArray(result?.files) || result.incompleteSearch === true) throw new Error("SUMMARY_INCOMPLETE");
                for (const file of result.files) {
                    if (!isId(file?.id) || typeof file.mimeType !== "string" || !file.mimeType ||
                        file.trashed !== false || !Array.isArray(file.parents) || file.parents.length !== 1 ||
                        !allowed.has(file.parents[0])) throw new Error("SUMMARY_INCOMPLETE");
                    if (seen.has(file.id)) continue;
                    seen.add(file.id);
                    if (file.mimeType === FOLDER) next.push(file.id);
                    else if (file.mimeType !== SHORTCUT) count++;
                }
                token = result.nextPageToken || null;
                if (token) {
                    if (typeof token !== "string" || tokens.has(token)) throw new Error("SUMMARY_INCOMPLETE");
                    tokens.add(token);
                }
            } while (token);
        }
        parents = next;
    }
    if (Date.now() >= deadline) throw new Error("SUMMARY_LIMIT");
    return count;
}

export default async (request, context) => {
    try {
        if (request.method !== "POST") return fail("Método no permitido.", 405);
        try { verifyRequestOrigin(request); }
        catch { return fail("Origen de solicitud no permitido.", 403); }
        const user = await getCurrentUser();
        if (!user) return fail("Debes iniciar sesión.", 401);
        if (!Array.isArray(user.roles) || !user.roles.includes("admin")) return fail("No tienes permisos para consultar el resumen.", 403);
        const store = getGoogleDriveStore(context);
        const connection = await store.get("connection", { type: "json", consistency: "strong" });
        if (!connection?.connected) return fail("Google Drive todavía no está conectado.", 409);
        const configuredOwner = (process.env.GOOGLE_DRIVE_OWNER_EMAIL || "").trim().toLowerCase();
        const savedOwner = (connection.ownerEmail || connection.email || "").trim().toLowerCase();
        if (!configuredOwner || configuredOwner !== savedOwner) return fail("La cuenta responsable no coincide con la conexión guardada.", 409);
        const rootId = connection.rootFolderId;
        if (!isId(rootId)) return fail("Primero debes preparar el almacenamiento de MILLA.", 409);
        const deadline = Date.now() + TIME_BUDGET_MS;
        const fields = new URLSearchParams({ fields: "id,mimeType,trashed" });
        const root = await googleDriveRequest(context, `/files/${encodeURIComponent(rootId)}?${fields}`, { signal: AbortSignal.timeout(TIME_BUDGET_MS) });
        if (root?.id !== rootId || root.mimeType !== FOLDER || root.trashed !== false) return fail("La carpeta principal no está disponible.", 409);
        const documents = await countDocuments(context, rootId, deadline);
        return json({ success: true, documents });
    } catch (error) {
        console.error("Error consultando el resumen documental:", error.message);
        if (error.message === "SUMMARY_LIMIT" || ["AbortError", "TimeoutError"].includes(error.name)) return fail("El conteo superó el límite de consulta. Intenta nuevamente.", 503);
        if (error.message === "SUMMARY_INCOMPLETE") return fail("No fue posible completar el conteo de documentos.", 502);
        if (["GOOGLE_DRIVE_NOT_CONNECTED", "GOOGLE_DRIVE_OWNER_MISMATCH", "GOOGLE_DRIVE_REAUTH_REQUIRED"].includes(error.message)) return fail("Revisa la conexión con Google Drive.", 409);
        if (error.status === 403 || error.status === 404) return fail("Google Drive rechazó el acceso al repositorio.", 403);
        if (error.status === 429) return fail("Google Drive está recibiendo demasiadas solicitudes. Intenta nuevamente.", 429);
        return fail("No fue posible consultar el total de documentos.", 500);
    }
};
