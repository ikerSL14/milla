import { createHash } from "node:crypto";
import {  verifyRequestOrigin } from "@netlify/identity";
import { getCurrentUser } from "./lib/current-user.mjs";
import { getGoogleDriveStore } from "./lib/google-drive-store.mjs";
import { googleDriveRequest } from "./lib/google-drive-api.mjs";
import { isPublished, PUBLICATION_KEY, PUBLISHED_VALUE } from "./lib/drive-publication.mjs";

const FOLDER = "application/vnd.google-apps.folder";
const MAX_DEPTH = 40;
const PAGE_SIZE = 25;
const TIME_BUDGET_MS = 18_000;
const MAX_PARENT_READS = 100;
const isId = value => typeof value === "string" && /^[a-zA-Z0-9_-]{1,256}$/.test(value);
const isToken = value => typeof value === "string" && value.length > 0 && value.length <= 8192;
const json = (data, status = 200) => Response.json(data, {
    status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }
});
const fail = (error, status) => json({ success: false, error }, status);

// Solo un rol miembro explícito. Los administradores conservan su propio endpoint.
export default async function memberDocuments(request, context) {
    try {
        if (request.method !== "POST") return fail("Método no permitido.", 405);
        try { await verifyRequestOrigin(request); }
        catch { return fail("Origen de solicitud no permitido.", 403); }
        const user = await getCurrentUser();
        if (!user) return fail("Debes iniciar sesión.", 401);
        if (!Array.isArray(user.roles) || !user.roles.includes("member") || user.roles.includes("admin")) {
            return fail("No tienes permisos para consultar estos documentos.", 403);
        }
        if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") || "")) {
            return fail("Solicitud no válida.", 415);
        }
        const body = await request.json().catch(() => null);
        if (!body || typeof body !== "object" || Array.isArray(body) ||
            Object.keys(body).some(key => key !== "pageToken") ||
            (body.pageToken != null && !isToken(body.pageToken))) {
            return fail("Solicitud no válida.", 400);
        }
        const store = getGoogleDriveStore(context);
        const connection = await store.get("connection", { type: "json", consistency: "strong" });
        const owner = (process.env.GOOGLE_DRIVE_OWNER_EMAIL || "").trim().toLowerCase();
        const savedOwner = (connection?.ownerEmail || connection?.email || "").trim().toLowerCase();
        const rootId = connection?.rootFolderId;
        if (!connection?.connected || !owner || owner !== savedOwner || !isId(rootId)) {
            return fail("El repositorio no está disponible. Contacta al administrador.", 409);
        }
        const deadline = Date.now() + TIME_BUDGET_MS;
        const drive = (path) => {
            const remaining = deadline - Date.now();
            if (remaining <= 0) throw new Error("MEMBER_LIST_LIMIT");
            return googleDriveRequest(context, path, { signal: AbortSignal.timeout(remaining) });
        };
        const folderQuery = new URLSearchParams({ fields: "id,name,mimeType,trashed,parents" });
        const readFolder = id => drive(`/files/${encodeURIComponent(id)}?${folderQuery}`);
        const root = await readFolder(rootId);
        if (root?.id !== rootId || root.mimeType !== FOLDER || root.trashed !== false) {
            return fail("El repositorio no está disponible. Contacta al administrador.", 409);
        }

        // Consulta exclusiva de candidatos publicados, sin escanear carpetas privadas.
        const query = new URLSearchParams({
            q: `trashed = false and appProperties has { key='${PUBLICATION_KEY}' and value='${PUBLISHED_VALUE}' }`,
            fields: "nextPageToken,incompleteSearch,files(id,name,mimeType,size,modifiedTime,parents,trashed,headRevisionId,appProperties,capabilities(canDownload))",
            pageSize: String(PAGE_SIZE), orderBy: "name_natural", spaces: "drive", corpora: "user"
        });
        if (body.pageToken != null) query.set("pageToken", body.pageToken);
        const listing = await drive(`/files?${query}`);
        if (!Array.isArray(listing?.files) || listing.files.length > PAGE_SIZE || listing.incompleteSearch === true ||
            (listing.nextPageToken != null && !isToken(listing.nextPageToken)) ||
            (listing.nextPageToken && listing.nextPageToken === body.pageToken)) {
            return fail("No fue posible completar la consulta de documentos.", 502);
        }

        // La propiedad de publicación no basta: comprobar revisión y ascendencia real.
        // Caché de metadatos por solicitud, nunca entre usuarios ni solicitudes.
        const folders = new Map([[rootId, root]]);
        let reads = 0;
        async function publishedPath(file) {
            const path = [];
            if (!Array.isArray(file.parents) || file.parents.length !== 1) return null;
            let id = file.parents[0];
            const visited = new Set([file.id]);
            for (let depth = 0; depth <= MAX_DEPTH; depth++) {
                if (!isId(id) || visited.has(id)) return null;
                if (id === rootId) return path.reverse();
                if (depth === MAX_DEPTH) return null;
                visited.add(id);
                if (!folders.has(id)) {
                    if (++reads > MAX_PARENT_READS) throw new Error("MEMBER_LIST_LIMIT");
                    try { folders.set(id, await readFolder(id)); }
                    catch (error) {
                        if ([403, 404].includes(error.status)) folders.set(id, null);
                        else throw error;
                    }
                }
                const folder = folders.get(id);
                if (folder?.id !== id || folder.mimeType !== FOLDER || folder.trashed !== false ||
                    typeof folder.name !== "string" || !folder.name ||
                    !Array.isArray(folder.parents) || folder.parents.length !== 1) return null;
                // Identificador de navegación opaco, no el ID real de Drive.
                path.push({ key: createHash("sha256").update(JSON.stringify([rootId, id])).digest("hex"), name: folder.name });
                id = folder.parents[0];
            }
            return null;
        }
        const files = [];
        const seen = new Set();
        for (const file of listing.files) {
            if (!isId(file?.id) || file.id === rootId || seen.has(file.id) ||
                typeof file.name !== "string" || !file.name || !isPublished(file, rootId)) continue;
            const path = await publishedPath(file);
            if (path === null) continue;
            seen.add(file.id);
            files.push({ id: file.id, name: file.name, mimeType: file.mimeType,
                size: file.size, path, modifiedTime: typeof file.modifiedTime === "string" ? file.modifiedTime : null });
        }
        if (Date.now() >= deadline) throw new Error("MEMBER_LIST_LIMIT");
        return json({ success: true, files, nextPageToken: listing.nextPageToken || null });
    } catch (error) {
        // No devolver mensajes de Google, identificadores internos ni información de la cuenta central.
        console.error("Error consultando documentos publicados de MILLA.", error?.name, error?.status);
        if (error?.message === "MEMBER_LIST_LIMIT" || ["AbortError", "TimeoutError"].includes(error?.name)) {
            return fail("La consulta tardó demasiado. Intenta nuevamente.", 503);
        }
        if (["GOOGLE_DRIVE_NOT_CONNECTED", "GOOGLE_DRIVE_OWNER_MISMATCH", "GOOGLE_DRIVE_REAUTH_REQUIRED"].includes(error?.message)) {
            return fail("El repositorio no está disponible. Contacta al administrador.", 409);
        }
        if (error?.status === 400) return fail("No fue posible continuar la consulta. Actualiza el listado.", 400);
        if (error?.status === 429) return fail("El repositorio está ocupado. Intenta nuevamente.", 429);
        return fail("No fue posible consultar los documentos disponibles.", 500);
    }
}
