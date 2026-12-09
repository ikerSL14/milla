import {  verifyRequestOrigin } from "@netlify/identity";
import { getCurrentUser } from "./lib/current-user.mjs";
import { getGoogleDriveStore } from "./lib/google-drive-store.mjs";
import { googleDriveRequest } from "./lib/google-drive-api.mjs";

const FOLDER_MIME_TYPE = "application/vnd.google-apps.folder";
const MAX_FOLDER_DEPTH = 40;
const SHORTCUT_MIME_TYPE = "application/vnd.google-apps.shortcut";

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
        fields: "id,name,mimeType,trashed,parents,modifiedTime,size,capabilities(canTrash)"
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
            return jsonError("No tienes permisos para eliminar documentos.", 403);
        }
        if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") || "")) {
            return jsonError("Solicitud no válida.", 415);
        }
        const body = await request.json().catch(() => null);
        if (!body || typeof body !== "object" || Array.isArray(body)) return jsonError("Solicitud no válida.", 400);
        const { fileId, expectedParentId, expectedName, expectedModifiedTime, confirmed } = body;
        if (!isDriveId(fileId) || !isDriveId(expectedParentId) ||
            typeof expectedName !== "string" || !expectedName || expectedName.length > 4096 ||
            typeof expectedModifiedTime !== "string" || expectedModifiedTime.length > 64 ||
            !Number.isFinite(Date.parse(expectedModifiedTime)) || confirmed !== true) {
            return jsonError("Solicitud de eliminación no válida. Actualiza el listado y confirma la operación.", 400);
        }
        const store = getGoogleDriveStore(context);
        const connection = await store.get("connection", { type: "json", consistency: "strong" });
        if (!connection?.connected) return jsonError("Google Drive todavía no está conectado.", 409);
        const configuredOwner = (process.env.GOOGLE_DRIVE_OWNER_EMAIL || "").trim().toLowerCase();
        const savedOwner = (connection.ownerEmail || connection.email || "").trim().toLowerCase();
        if (!configuredOwner || configuredOwner !== savedOwner) return jsonError("La cuenta responsable no coincide con la conexión guardada.", 409);
        if (!isDriveId(connection.rootFolderId)) return jsonError("Primero debes preparar el almacenamiento de MILLA.", 409);
        if (fileId === connection.rootFolderId) return jsonError("No puedes eliminar la carpeta principal de MILLA.", 403);
        const root = await readItem(context, connection.rootFolderId);
        if (root?.id !== connection.rootFolderId || root.mimeType !== FOLDER_MIME_TYPE || root.trashed !== false) {
            return jsonError("La carpeta principal no está disponible.", 409);
        }
        const item = await readItem(context, fileId);
        if (item?.id !== fileId || item.trashed !== false || typeof item.name !== "string" ||
            typeof item.mimeType !== "string" || !item.mimeType || item.mimeType === SHORTCUT_MIME_TYPE ||
            !Array.isArray(item.parents) || item.parents.length !== 1 || !isDriveId(item.parents[0])) {
            return jsonError("El documento no está disponible dentro de MILLA_DOCUMENTOS.", 403);
        }
        const path = await readFolderPath(context, item.parents[0], root, new Map([[item.id, item]]));
        if (!path || path.some(folder => folder.id === fileId) ||
            (item.mimeType === FOLDER_MIME_TYPE && path.length > MAX_FOLDER_DEPTH)) {
            return jsonError("El documento no está disponible dentro de MILLA_DOCUMENTOS.", 403);
        }
        if (item.capabilities?.canTrash !== true) return jsonError("Google Drive no permite enviar este documento a la papelera.", 403);
        if (item.parents[0] !== expectedParentId || item.name !== expectedName || item.modifiedTime !== expectedModifiedTime) {
            return jsonError("El documento cambió. Actualiza el listado antes de continuar.", 409);
        }
        // La API mueve el elemento a la papelera, no lo borra permanentemente.
        // En carpetas, Drive también oculta los descendientes por herencia.
        const query = new URLSearchParams({ fields: "id,name,mimeType,trashed,explicitlyTrashed" });
        const updated = await googleDriveRequest(context, `/files/${encodeURIComponent(fileId)}?${query.toString()}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ trashed: true })
        });
        if (updated?.id !== fileId || updated.trashed !== true || updated.explicitlyTrashed !== true ||
            updated.name !== item.name || updated.mimeType !== item.mimeType) {
            return jsonError("No se pudo confirmar el envío a la papelera. Actualiza el listado antes de volver a intentar.", 409);
        }
        return json({ success: true, trashed: true, file: {
            id: updated.id, name: updated.name, mimeType: updated.mimeType,
            isFolder: updated.mimeType === FOLDER_MIME_TYPE
        } });
    } catch (error) {
        console.error("Error enviando documento MILLA a la papelera:", error.status || "TRASH_FAILED");
        if (["GOOGLE_DRIVE_NOT_CONNECTED", "GOOGLE_DRIVE_OWNER_MISMATCH", "GOOGLE_DRIVE_REAUTH_REQUIRED"].includes(error.message)) {
            return jsonError("Revisa la autorización de la conexión central de Google Drive.", 409);
        }
        if (error.message === "GOOGLE_OAUTH_CONFIGURATION_MISSING") return jsonError("Falta configuración OAuth en Netlify.", 500);
        if (error.status === 403 || error.status === 404) return jsonError("El documento no está disponible o Google Drive rechazó el acceso.", 403);
        if (error.status === 400) return jsonError("Google Drive rechazó la operación. Actualiza el listado.", 400);
        if (error.status === 429) return jsonError("Google Drive está recibiendo demasiadas solicitudes. Actualiza el listado antes de intentar nuevamente.", 429);
        return jsonError("No fue posible confirmar el envío a la papelera. Actualiza el listado antes de volver a intentar.", 500);
    }
};
