import { createHash } from "node:crypto";
import {  verifyRequestOrigin } from "@netlify/identity";
import { getCurrentUser } from "./lib/current-user.mjs";
import { getGoogleDriveStore } from "./lib/google-drive-store.mjs";
import { googleDriveRequest } from "./lib/google-drive-api.mjs";

const FOLDER_MIME_TYPE = "application/vnd.google-apps.folder";
const MAX_FOLDER_DEPTH = 40;
const MAX_NAME_LENGTH = 200;
const MAX_FILE_BYTES = 4_000_000;
const MAX_REQUEST_BYTES = MAX_FILE_BYTES + 65_536;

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
        fields: "id,name,mimeType,trashed,parents,modifiedTime,size,version,md5Checksum,capabilities(canModifyContent)"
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

        const folder = await readItem(context, currentId);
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

// Conserva la última extensión visible de los documentos (no la de las carpetas).
function extension(name) {
    const index = name.lastIndexOf(".");
    return index > 0 && index < name.length - 1 ? name.slice(index) : "";
}

// El navegador envía FormData con un archivo y los datos del documento original.
// Se limita también el cuerpo completo antes de interpretar las partes.
async function readUploadForm(request) {
    const contentType = request.headers.get("content-type") || "";
    if (!/^multipart\/form-data\s*;/i.test(contentType)) {
        return { error: "Envía el archivo mediante un formulario multipart.", status: 415 };
    }
    const length = request.headers.get("content-length");
    if (length !== null && Number(length) > MAX_REQUEST_BYTES) {
        return { error: "El archivo supera el límite de 4 MB.", status: 413 };
    }
    const reader = request.body?.getReader();
    if (!reader) return { error: "Solicitud sin archivo.", status: 400 };
    const chunks = [];
    let total = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.byteLength;
            if (total > MAX_REQUEST_BYTES) {
                void reader.cancel().catch(() => {});
                return { error: "El archivo supera el límite de 4 MB.", status: 413 };
            }
            chunks.push(Buffer.from(value));
        }
        const form = await new Response(Buffer.concat(chunks, total), {
            headers: { "Content-Type": contentType }
        }).formData();
        return { form };
    } catch {
        return { error: "No se pudo leer el formulario de subida.", status: 400 };
    } finally {
        reader.releaseLock();
    }
}

function validMime(value) {
    return typeof value === "string" && /^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/i.test(value) &&
        !value.toLowerCase().startsWith("application/vnd.google-apps.");
}

function validFileName(name) {
    return typeof name === "string" && !!name.trim() && name.length <= MAX_NAME_LENGTH &&
        !/[\u0000-\u001f\u007f/\\]/u.test(name) && name !== "." && name !== "..";
}

function sameParent(item, folderId) {
    return Array.isArray(item?.parents) && item.parents.length === 1 && item.parents[0] === folderId;
}

function matchesExpected(item, fileId, folderId, expectedName, expectedModifiedTime) {
    return item?.id === fileId && item.trashed === false && sameParent(item, folderId) &&
        item.name === expectedName && item.modifiedTime === expectedModifiedTime;
}

export default async (request, context) => {
    try {
        if (request.method !== "POST") return jsonError("Método no permitido.", 405);
        try { verifyRequestOrigin(request); } catch { return jsonError("Origen de solicitud no permitido.", 403); }
        const user = await getCurrentUser();
        if (!user) return jsonError("Debes iniciar sesión.", 401);
        if (!Array.isArray(user.roles) || !user.roles.includes("admin")) {
            return jsonError("No tienes permisos para reemplazar documentos.", 403);
        }
        const parsed = await readUploadForm(request);
        if (parsed.error) return jsonError(parsed.error, parsed.status);
        const { form } = parsed;
        const keys = ["fileId", "folderId", "expectedName", "expectedModifiedTime", "file"];
        if (Array.from(form.keys()).length !== keys.length || keys.some(key => form.getAll(key).length !== 1)) {
            return jsonError("Envía un solo archivo y los datos del documento original.", 400);
        }
        const fileId = form.get("fileId");
        const folderId = form.get("folderId");
        const expectedName = form.get("expectedName");
        const expectedModifiedTime = form.get("expectedModifiedTime");
        const file = form.get("file");
        if (!isDriveId(fileId) || !isDriveId(folderId) || typeof expectedName !== "string" ||
            !expectedName || expectedName.length > 4096 || typeof expectedModifiedTime !== "string" ||
            expectedModifiedTime.length > 64 || !Number.isFinite(Date.parse(expectedModifiedTime))) {
            return jsonError("Datos del documento no válidos. Actualiza el listado.", 400);
        }
        if (!file || typeof file === "string" || typeof file.arrayBuffer !== "function" || !validFileName(file.name)) {
            return jsonError("Selecciona un archivo con un nombre válido (máximo 200 caracteres).", 400);
        }
        if (!file.size) return jsonError("El archivo está vacío.", 400);
        if (file.size > MAX_FILE_BYTES) return jsonError("El archivo supera el límite de 4 MB.", 413);
        const bytes = Buffer.from(await file.arrayBuffer());
        const checksum = createHash("md5").update(bytes).digest("hex");
        const store = getGoogleDriveStore(context);
        const connection = await store.get("connection", { type: "json", consistency: "strong" });
        if (!connection?.connected) return jsonError("Google Drive todavía no está conectado.", 409);
        const configuredOwner = (process.env.GOOGLE_DRIVE_OWNER_EMAIL || "").trim().toLowerCase();
        const savedOwner = (connection.ownerEmail || connection.email || "").trim().toLowerCase();
        if (!configuredOwner || configuredOwner !== savedOwner) return jsonError("La cuenta responsable no coincide con la conexión guardada.", 409);
        if (!isDriveId(connection.rootFolderId)) return jsonError("Primero debes preparar el almacenamiento de MILLA.", 409);
        if (fileId === connection.rootFolderId || fileId === folderId) return jsonError("No puedes reemplazar una carpeta.", 403);
        const root = await readItem(context, connection.rootFolderId);
        if (root?.id !== connection.rootFolderId || root.mimeType !== FOLDER_MIME_TYPE || root.trashed !== false) {
            return jsonError("La carpeta principal no está disponible.", 409);
        }
        const path = await readFolderPath(context, folderId, root);
        if (!path || path.some(folder => folder.id === fileId)) {
            return jsonError("El documento no está disponible dentro de MILLA_DOCUMENTOS.", 403);
        }
        // Leer el archivo justo antes de modificarlo, después de validar la ruta.
        const item = await readItem(context, fileId);
        if (item?.id !== fileId || item.trashed !== false || !sameParent(item, folderId) || !validMime(item.mimeType)) {
            return jsonError("El archivo no está disponible dentro de esta carpeta o no admite reemplazo.", 403);
        }
        if (item.capabilities?.canModifyContent !== true) return jsonError("Google Drive no permite modificar este documento.", 403);
        if (!matchesExpected(item, fileId, folderId, expectedName, expectedModifiedTime)) {
            return jsonError("El documento cambió. Actualiza el listado antes de continuar.", 409);
        }
        if (extension(file.name).toLowerCase() !== extension(item.name).toLowerCase()) {
            return jsonError("Selecciona un archivo con la misma extensión del documento original.", 400);
        }
        // Algunos navegadores no conocen el MIME. No confiar en él como prueba
        // del contenido; se conserva siempre el MIME registrado en Drive.
        const mime = file.type.toLowerCase();
        if (mime && mime !== "application/octet-stream" && mime !== item.mimeType.toLowerCase()) {
            return jsonError("Selecciona un archivo del mismo tipo que el original.", 400);
        }
        if (item.md5Checksum === checksum && Number(item.size) === bytes.length) {
            return json({ success: true, changed: false, file: { id: item.id, name: item.name, mimeType: item.mimeType,
                isFolder: false, size: item.size, modifiedTime: item.modifiedTime } });
        }
        // PATCH de contenido únicamente; no enviar nombre, padres ni permisos.
        const query = new URLSearchParams({ uploadType: "media", fields: "id,name,mimeType,parents,trashed,size,modifiedTime,md5Checksum" });
        const updated = await googleDriveRequest(context,
            `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?${query.toString()}`, {
                method: "PATCH", headers: { "Content-Type": item.mimeType }, body: bytes
            });
        if (updated?.id !== fileId || updated.name !== item.name || updated.mimeType !== item.mimeType ||
            updated.trashed !== false || !sameParent(updated, folderId) || Number(updated.size) !== bytes.length ||
            updated.md5Checksum !== checksum || typeof updated.modifiedTime !== "string") {
            return jsonError("No se pudo confirmar el reemplazo. Actualiza el listado antes de volver a intentar.", 409);
        }
        return json({ success: true, changed: true, file: { id: updated.id, name: updated.name, mimeType: updated.mimeType,
            isFolder: false, size: updated.size, modifiedTime: updated.modifiedTime } });
    } catch (error) {
        console.error("Error reemplazando documento MILLA:", error.status || "REPLACE_FAILED");
        if (["GOOGLE_DRIVE_NOT_CONNECTED", "GOOGLE_DRIVE_OWNER_MISMATCH", "GOOGLE_DRIVE_REAUTH_REQUIRED"].includes(error.message)) {
            return jsonError("Revisa la autorización de la conexión central de Google Drive.", 409);
        }
        if (error.message === "GOOGLE_OAUTH_CONFIGURATION_MISSING") return jsonError("Falta configuración OAuth en Netlify.", 500);
        if (error.status === 403 || error.status === 404) return jsonError("El documento no está disponible o Google Drive rechazó el acceso. Actualiza el listado.", 403);
        if (error.status === 400) return jsonError("Google Drive rechazó el reemplazo. Actualiza el listado.", 400);
        if (error.status === 429) return jsonError("Google Drive está recibiendo demasiadas solicitudes. Actualiza el listado antes de intentar nuevamente.", 429);
        return jsonError("No fue posible confirmar el reemplazo. Actualiza el listado antes de volver a intentar.", 500);
    }
};
