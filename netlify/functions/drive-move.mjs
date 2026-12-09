import {  verifyRequestOrigin } from "@netlify/identity";
import { getCurrentUser } from "./lib/current-user.mjs";
import { getGoogleDriveStore } from "./lib/google-drive-store.mjs";
import { googleDriveRequest } from "./lib/google-drive-api.mjs";

const FOLDER_MIME_TYPE = "application/vnd.google-apps.folder";
const MAX_FOLDER_DEPTH = 40;
const MAX_TREE_PAGES = 40;
const TREE_CHECK_MS = 15_000;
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
        fields: "id,name,mimeType,trashed,parents,modifiedTime,size,capabilities(canMoveItemWithinDrive,canAddChildren)"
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

// Solo se necesita inspeccionar el árbol cuando una carpeta gana profundidad.
// Se limita el trabajo y se rechaza el movimiento si la inspección no concluye.
async function checkSubtreeDepth(context, folderId, newDepth) {
    const queue = [{ id: folderId, depth: newDepth }];
    const visited = new Set([folderId]);
    const deadline = Date.now() + TREE_CHECK_MS;
    let pages = 0;
    for (let i = 0; i < queue.length; i++) {
        const parent = queue[i];
        let pageToken = null;
        do {
            if (++pages > MAX_TREE_PAGES || Date.now() >= deadline) return false;
            const query = new URLSearchParams({
                q: `'${parent.id}' in parents and trashed = false and mimeType = '${FOLDER_MIME_TYPE}'`,
                fields: "nextPageToken,incompleteSearch,files(id,mimeType,trashed,parents)",
                pageSize: "100", spaces: "drive"
            });
            if (pageToken) query.set("pageToken", pageToken);
            const listing = await googleDriveRequest(context, `/files?${query.toString()}`);
            if (!Array.isArray(listing?.files) || listing.incompleteSearch === true || Date.now() >= deadline) return false;
            for (const child of listing.files) {
                if (!isDriveId(child?.id) || visited.has(child.id) || child.trashed !== false ||
                    child.mimeType !== FOLDER_MIME_TYPE || child.parents?.length !== 1 ||
                    child.parents[0] !== parent.id || parent.depth + 1 > MAX_FOLDER_DEPTH) return false;
                visited.add(child.id);
                queue.push({ id: child.id, depth: parent.depth + 1 });
                if (queue.length > MAX_TREE_PAGES) return false;
            }
            pageToken = listing.nextPageToken || null;
            if (pageToken !== null && typeof pageToken !== "string") return false;
        } while (pageToken);
    }
    return true;
}

function result(item, changed, destinationId) {
    return json({ success: true, changed, destinationFolderId: destinationId, file: {
        id: item.id, name: item.name, mimeType: item.mimeType,
        isFolder: item.mimeType === FOLDER_MIME_TYPE,
        size: item.size ?? null, modifiedTime: item.modifiedTime ?? null,
        parentFolderId: destinationId
    } });
}

export default async (request, context) => {
    try {
        if (request.method !== "POST") return jsonError("Método no permitido.", 405);
        try { verifyRequestOrigin(request); } catch { return jsonError("Origen de solicitud no permitido.", 403); }
        const user = await getCurrentUser();
        if (!user) return jsonError("Debes iniciar sesión.", 401);
        if (!Array.isArray(user.roles) || !user.roles.includes("admin")) {
            return jsonError("No tienes permisos para mover documentos.", 403);
        }
        if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") || "")) {
            return jsonError("Solicitud no válida.", 415);
        }
        const body = await request.json().catch(() => null);
        if (!body || typeof body !== "object" || Array.isArray(body)) return jsonError("Solicitud no válida.", 400);
        const { fileId, destinationFolderId, expectedParentId, expectedName } = body;
        if (![fileId, destinationFolderId, expectedParentId].every(isDriveId) ||
            typeof expectedName !== "string" || !expectedName || expectedName.length > 4096) {
            return jsonError("Solicitud de movimiento no válida. Actualiza el listado.", 400);
        }
        const store = getGoogleDriveStore(context);
        const connection = await store.get("connection", { type: "json", consistency: "strong" });
        if (!connection?.connected) return jsonError("Google Drive todavía no está conectado.", 409);
        const configuredOwner = (process.env.GOOGLE_DRIVE_OWNER_EMAIL || "").trim().toLowerCase();
        const savedOwner = (connection.ownerEmail || connection.email || "").trim().toLowerCase();
        if (!configuredOwner || configuredOwner !== savedOwner) return jsonError("La cuenta responsable no coincide con la conexión guardada.", 409);
        if (!isDriveId(connection.rootFolderId)) return jsonError("Primero debes preparar el almacenamiento de MILLA.", 409);
        if (fileId === connection.rootFolderId) return jsonError("No puedes mover la carpeta principal de MILLA.", 403);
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
        const cache = new Map([[root.id, root], [item.id, item]]);
        const sourcePath = await readFolderPath(context, item.parents[0], root, cache);
        const destinationPath = await readFolderPath(context, destinationFolderId, root, cache);
        const isFolder = item.mimeType === FOLDER_MIME_TYPE;
        if (!sourcePath || sourcePath.some(folder => folder.id === fileId) || !destinationPath) {
            return jsonError("El origen o destino no está disponible dentro de MILLA_DOCUMENTOS.", 403);
        }
        if (destinationPath.some(folder => folder.id === fileId)) {
            return jsonError("No puedes mover una carpeta dentro de sí misma o de sus subcarpetas.", 400);
        }
        if (item.parents[0] !== expectedParentId || item.name !== expectedName) {
            return jsonError("El documento cambió. Actualiza el listado antes de continuar.", 409);
        }
        if (destinationFolderId === item.parents[0]) return result(item, false, destinationFolderId);
        if (item.capabilities?.canMoveItemWithinDrive !== true || cache.get(destinationFolderId)?.capabilities?.canAddChildren !== true) {
            return jsonError("Google Drive no permite mover el documento a esta carpeta.", 403);
        }
        if (isFolder && (destinationPath.length > MAX_FOLDER_DEPTH ||
            (destinationPath.length > sourcePath.length && !await checkSubtreeDepth(context, fileId, destinationPath.length)))) {
            return jsonError("No se pudo validar la profundidad de las subcarpetas. Elige una ubicación menos profunda o mueve grupos más pequeños.", 409);
        }
        const query = new URLSearchParams({
            addParents: destinationFolderId, removeParents: item.parents[0],
            fields: "id,name,mimeType,parents,trashed,modifiedTime,size"
        });
        const updated = await googleDriveRequest(context, `/files/${encodeURIComponent(fileId)}?${query.toString()}`, {
            method: "PATCH", headers: { "Content-Type": "application/json" }, body: "{}"
        });
        if (updated?.id !== fileId || updated.name !== item.name || updated.mimeType !== item.mimeType ||
            updated.trashed !== false || !Array.isArray(updated.parents) || updated.parents.length !== 1 ||
            updated.parents[0] !== destinationFolderId) {
            return jsonError("No se pudo confirmar el movimiento. Actualiza el listado antes de volver a intentar.", 409);
        }
        return result(updated, true, destinationFolderId);
    } catch (error) {
        console.error("Error moviendo documento MILLA:", error.status || "MOVE_FAILED");
        if (["GOOGLE_DRIVE_NOT_CONNECTED", "GOOGLE_DRIVE_OWNER_MISMATCH", "GOOGLE_DRIVE_REAUTH_REQUIRED"].includes(error.message)) {
            return jsonError("Revisa la autorización de la conexión central de Google Drive.", 409);
        }
        if (error.message === "GOOGLE_OAUTH_CONFIGURATION_MISSING") return jsonError("Falta configuración OAuth en Netlify.", 500);
        if (error.status === 403 || error.status === 404) return jsonError("El documento o destino no está disponible o Google Drive rechazó el acceso.", 403);
        if (error.status === 400) return jsonError("Google Drive rechazó el movimiento. Actualiza el listado.", 400);
        if (error.status === 429) return jsonError("Google Drive está recibiendo demasiadas solicitudes. Actualiza el listado antes de intentar nuevamente.", 429);
        return jsonError("No fue posible confirmar el movimiento. Actualiza el listado antes de volver a intentar.", 500);
    }
};
