import {  verifyRequestOrigin } from "@netlify/identity";
import { getCurrentUser } from "./lib/current-user.mjs";
import { getGoogleDriveStore } from "./lib/google-drive-store.mjs";
import { googleDriveRequest } from "./lib/google-drive-api.mjs";

const FOLDER_MIME_TYPE = "application/vnd.google-apps.folder";
const MAX_FOLDER_DEPTH = 40;
import { PUBLICATION_KEY, REVISION_KEY, PUBLISHED_VALUE, publicationFingerprint,
    isPublishable, isPublished, publicationFields } from "./lib/drive-publication.mjs";

const ITEM_FIELDS = "id,name,mimeType,trashed,parents,modifiedTime,size,version,headRevisionId,appProperties,capabilities(canEdit,canDownload)";

function json(data, status = 200) {
    return Response.json(data, {
        status,
        headers: { "Cache-Control": "no-store" }
    });
}

function jsonError(message, status) {
    return json({ success: false, error: message }, status);
}

function isDriveId(value) {
    return typeof value === "string" && /^[a-zA-Z0-9_-]{1,256}$/.test(value);
}

function folderInfo(folder) {
    return { id: folder.id, name: folder.name };
}

async function readItem(context, id) {
    const query = new URLSearchParams({
        fields: ITEM_FIELDS
    });
    try {
        return await googleDriveRequest(
            context,
            `/files/${encodeURIComponent(id)}?${query.toString()}`
        );
    } catch (error) {
        if (error.status === 404) return null;
        throw error;
    }
}

// Recorre los padres hasta la raíz guardada, sin confiar en datos del cliente.
// Los accesos por atajos, carpetas eliminadas y rutas ambiguas se rechazan.
async function readFolderPath(context, folderId, root, cache = new Map()) {
    if (folderId === root.id) return [folderInfo(root)];

    const path = [];
    const visited = new Set();
    let currentId = folderId;

    for (let depth = 0; depth < MAX_FOLDER_DEPTH; depth++) {
        if (currentId === root.id) {
            return [folderInfo(root), ...path.reverse()];
        }
        if (!isDriveId(currentId) || visited.has(currentId)) return null;
        visited.add(currentId);

        const folder = cache.has(currentId) ? cache.get(currentId) : await readItem(context, currentId);
        cache.set(currentId, folder);
        if (
            folder?.id !== currentId ||
            folder.mimeType !== FOLDER_MIME_TYPE ||
            folder.trashed !== false ||
            !Array.isArray(folder.parents) ||
            folder.parents.length !== 1
        ) return null;

        path.push(folderInfo(folder));
        currentId = folder.parents[0];
    }

    return currentId === root.id
        ? [folderInfo(root), ...path.reverse()]
        : null;
}

export default async (request, context) => {
    try {
        if (request.method !== "POST") return jsonError("Método no permitido.", 405);
        try { verifyRequestOrigin(request); } catch { return jsonError("Origen de solicitud no permitido.", 403); }
        const user = await getCurrentUser();
        if (!user) return jsonError("Debes iniciar sesión.", 401);
        if (!Array.isArray(user.roles) || !user.roles.includes("admin")) {
            return jsonError("No tienes permisos para publicar documentos.", 403);
        }
        if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") || "")) {
            return jsonError("Solicitud no válida.", 415);
        }
        const body = await request.json().catch(() => null);
        if (!body || typeof body !== "object" || Array.isArray(body)) return jsonError("Solicitud no válida.", 400);
        const { fileId, expectedParentId, expectedVersion, published, confirmed } = body;
        if (!isDriveId(fileId) || !isDriveId(expectedParentId) ||
            typeof expectedVersion !== "string" || !/^\d{1,30}$/.test(expectedVersion) ||
            typeof published !== "boolean" || confirmed !== true) {
            return jsonError("Solicitud de publicación no válida. Actualiza el listado y confirma la operación.", 400);
        }
        const store = getGoogleDriveStore(context);
        const connection = await store.get("connection", { type: "json", consistency: "strong" });
        if (!connection?.connected) return jsonError("Google Drive todavía no está conectado.", 409);
        const configuredOwner = (process.env.GOOGLE_DRIVE_OWNER_EMAIL || "").trim().toLowerCase();
        const savedOwner = (connection.ownerEmail || connection.email || "").trim().toLowerCase();
        if (!configuredOwner || configuredOwner !== savedOwner) return jsonError("La cuenta responsable no coincide con la conexión guardada.", 409);
        if (!isDriveId(connection.rootFolderId)) return jsonError("Primero debes preparar el almacenamiento de MILLA.", 409);
        if (fileId === connection.rootFolderId) return jsonError("No puedes publicar la carpeta principal de MILLA.", 403);
        const root = await readItem(context, connection.rootFolderId);
        if (root?.id !== connection.rootFolderId || root.mimeType !== FOLDER_MIME_TYPE || root.trashed !== false) {
            return jsonError("La carpeta principal no está disponible.", 409);
        }
        const item = await readItem(context, fileId);
        if (item?.id !== fileId || item.trashed !== false || typeof item.name !== "string" ||
            typeof item.mimeType !== "string" || !item.mimeType || item.mimeType.startsWith("application/vnd.google-apps.") ||
            !Array.isArray(item.parents) || item.parents.length !== 1 || !isDriveId(item.parents[0])) {
            return jsonError("El documento no está disponible dentro de MILLA_DOCUMENTOS.", 403);
        }
        const path = await readFolderPath(context, item.parents[0], root);
        if (!path || path.some(folder => folder.id === fileId)) {
            return jsonError("El documento no está disponible dentro de MILLA_DOCUMENTOS.", 403);
        }
        if (item.capabilities?.canEdit !== true) return jsonError("Google Drive no permite modificar este documento.", 403);
        if (item.parents[0] !== expectedParentId || item.version !== expectedVersion) {
            return jsonError("El documento cambió. Actualiza el listado antes de continuar.", 409);
        }
        if (published && !isPublishable(item, root.id)) {
            return jsonError("Solo se pueden publicar archivos descargables de hasta 4 MB con una revisión disponible.", 415);
        }
        const hasMarkers = item.appProperties?.[PUBLICATION_KEY] != null || item.appProperties?.[REVISION_KEY] != null;
        const result = (file, changed) => json({ success: true, changed, file: {
            id: file.id, name: file.name, modifiedTime: file.modifiedTime ?? null,
            ...publicationFields(file, root.id)
        } });
        if (published ? isPublished(item, root.id) : !hasMarkers) return result(item, false);
        // Solo se modifican propiedades privadas de la aplicación, nunca permisos de Drive.
        const query = new URLSearchParams({ fields: ITEM_FIELDS });
        const updated = await googleDriveRequest(context, `/files/${encodeURIComponent(fileId)}?${query}`, {
            method: "PATCH", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ appProperties: {
                [PUBLICATION_KEY]: published ? PUBLISHED_VALUE : null,
                [REVISION_KEY]: published ? publicationFingerprint(item, root.id) : null
            } })
        });
        if (updated?.id !== fileId || updated.trashed !== false || updated.name !== item.name ||
            updated.mimeType !== item.mimeType || !Array.isArray(updated.parents) || updated.parents.length !== 1 ||
            updated.parents[0] !== expectedParentId ||
            (published ? (!isPublished(updated, root.id) || updated.headRevisionId !== item.headRevisionId) :
                (updated.appProperties?.[PUBLICATION_KEY] != null || updated.appProperties?.[REVISION_KEY] != null))) {
            return jsonError("No se pudo confirmar el cambio de visibilidad. Actualiza el listado.", 409);
        }
        return result(updated, true);
    } catch (error) {
        console.error("Error actualizando visibilidad MILLA:", error.status || "PUBLICATION_FAILED");
        if (["GOOGLE_DRIVE_NOT_CONNECTED", "GOOGLE_DRIVE_OWNER_MISMATCH", "GOOGLE_DRIVE_REAUTH_REQUIRED"].includes(error.message)) {
            return jsonError("Revisa la autorización de la conexión central de Google Drive.", 409);
        }
        if (error.message === "GOOGLE_OAUTH_CONFIGURATION_MISSING") return jsonError("Falta configuración OAuth en Netlify.", 500);
        if (error.status === 403 || error.status === 404) return jsonError("El documento no está disponible o Google Drive rechazó el acceso.", 403);
        if (error.status === 400) return jsonError("Google Drive rechazó la operación. Actualiza el listado.", 400);
        if (error.status === 429) return jsonError("Google Drive está recibiendo demasiadas solicitudes. Intenta nuevamente.", 429);
        return jsonError("No fue posible confirmar el cambio de visibilidad. Actualiza el listado.", 500);
    }
};
