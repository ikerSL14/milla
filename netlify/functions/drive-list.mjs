import {  verifyRequestOrigin } from "@netlify/identity";
import { getCurrentUser } from "./lib/current-user.mjs";
import { getGoogleDriveStore } from "./lib/google-drive-store.mjs";
import { googleDriveRequest } from "./lib/google-drive-api.mjs";

import { publicationFields } from "./lib/drive-publication.mjs";

const FOLDER_MIME_TYPE = "application/vnd.google-apps.folder";
const MAX_FOLDER_DEPTH = 40;
const PAGE_SIZE = 100;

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

async function readFolder(context, id) {
    const query = new URLSearchParams({
        fields: "id,name,mimeType,trashed,parents"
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
async function readFolderPath(context, folderId, root) {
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

        const folder = await readFolder(context, currentId);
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
        if (request.method !== "POST") {
            return jsonError("Método no permitido.", 405);
        }

        try {
            verifyRequestOrigin(request);
        } catch {
            return jsonError("Origen de solicitud no permitido.", 403);
        }

        const user = await getCurrentUser();
        if (!user) return jsonError("Debes iniciar sesión.", 401);
        if (!Array.isArray(user.roles) || !user.roles.includes("admin")) {
            return jsonError("No tienes permisos para consultar los documentos.", 403);
        }

        const body = await request.json().catch(() => null);
        if (!body || typeof body !== "object" || Array.isArray(body)) {
            return jsonError("Solicitud no válida.", 400);
        }

        const { folderId, pageToken } = body;
        if (folderId != null && !isDriveId(folderId)) {
            return jsonError("Identificador de carpeta no válido.", 400);
        }
        if (pageToken != null && (
            typeof pageToken !== "string" ||
            !pageToken.length || pageToken.length > 8192
        )) {
            return jsonError("Token de paginación no válido.", 400);
        }

        const store = getGoogleDriveStore(context);
        const connection = await store.get("connection", {
            type: "json",
            consistency: "strong"
        });

        if (!connection?.connected) {
            return jsonError("Google Drive todavía no está conectado.", 409);
        }

        const configuredOwner = (process.env.GOOGLE_DRIVE_OWNER_EMAIL || "")
            .trim().toLowerCase();
        const savedOwner = (connection.ownerEmail || connection.email || "")
            .trim().toLowerCase();
        if (!configuredOwner || configuredOwner !== savedOwner) {
            return jsonError("La cuenta responsable no coincide con la conexión guardada.", 409);
        }

        if (!isDriveId(connection.rootFolderId)) {
            return jsonError("Primero debes preparar el almacenamiento de MILLA.", 409);
        }

        const root = await readFolder(context, connection.rootFolderId);
        if (
            root?.id !== connection.rootFolderId ||
            root.mimeType !== FOLDER_MIME_TYPE ||
            root.trashed !== false
        ) {
            return jsonError("La carpeta principal no está disponible. Revisa el almacenamiento de MILLA.", 409);
        }

        const currentId = folderId ?? root.id;
        const breadcrumbs = await readFolderPath(context, currentId, root);
        if (!breadcrumbs) {
            return jsonError("La carpeta no está disponible dentro de MILLA_DOCUMENTOS.", 403);
        }

        // currentId ya fue validado como ID de Drive y descendiente de la raíz.
        const query = new URLSearchParams({
            q: `'${currentId}' in parents and trashed = false`,
            fields: "nextPageToken,files(id,name,mimeType,size,modifiedTime,parents,trashed,version,headRevisionId,appProperties,capabilities(canEdit,canDownload))",
            pageSize: String(PAGE_SIZE),
            orderBy: "folder,name_natural",
            spaces: "drive"
        });
        if (pageToken != null) query.set("pageToken", pageToken);

        const listing = await googleDriveRequest(context, `/files?${query.toString()}`);
        if (!Array.isArray(listing?.files)) {
            return jsonError("Google Drive devolvió un listado no válido.", 502);
        }

        // Defensa adicional: no devolver elementos ajenos a la carpeta consultada.
        if (listing.files.some((file) => (
            file.trashed !== false || !file.parents?.includes(currentId)
        ))) {
            return jsonError("No fue posible validar los elementos de la carpeta.", 409);
        }

        return json({
            success: true,
            root: folderInfo(root),
            folder: breadcrumbs[breadcrumbs.length - 1],
            parentFolderId: breadcrumbs.length > 1
                ? breadcrumbs[breadcrumbs.length - 2].id
                : null,
            breadcrumbs,
            files: listing.files.map((file) => ({
                id: file.id,
                name: file.name,
                mimeType: file.mimeType,
                isFolder: file.mimeType === FOLDER_MIME_TYPE,
                size: file.size ?? null,
                modifiedTime: file.modifiedTime ?? null,
                ...publicationFields(file, root.id)
            })),
            nextPageToken: listing.nextPageToken || null
        });
    } catch (error) {
        console.error("Error consultando documentos de MILLA:", error.message);

        if (error.message === "GOOGLE_DRIVE_NOT_CONNECTED") {
            return jsonError("Google Drive todavía no está conectado.", 409);
        }
        if (error.message === "GOOGLE_DRIVE_OWNER_MISMATCH") {
            return jsonError("La cuenta responsable no coincide con la conexión guardada.", 409);
        }
        if (error.message === "GOOGLE_DRIVE_REAUTH_REQUIRED") {
            return jsonError("La autorización de Google Drive venció. La cuenta responsable debe volver a autorizarla.", 409);
        }
        if (error.message === "GOOGLE_OAUTH_CONFIGURATION_MISSING") {
            return jsonError("Falta configuración OAuth en Netlify.", 500);
        }
        if (error.status === 403 || error.status === 404) {
            return jsonError("La carpeta no está disponible o Google Drive rechazó el acceso.", 403);
        }
        if (error.status === 400) {
            return jsonError("Google Drive rechazó la consulta. Vuelve a cargar la carpeta.", 400);
        }
        if (error.status === 429) {
            return jsonError("Google Drive está recibiendo demasiadas solicitudes. Intenta nuevamente.", 429);
        }

        return jsonError("No fue posible consultar los documentos de MILLA.", 500);
    }
};
