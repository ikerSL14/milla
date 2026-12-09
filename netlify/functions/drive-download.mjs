import { createHash } from "node:crypto";
import {  verifyRequestOrigin } from "@netlify/identity";
import { getCurrentUser } from "./lib/current-user.mjs";
import { getGoogleDriveStore } from "./lib/google-drive-store.mjs";
import { googleDriveRequest, getGoogleDriveAccessToken } from "./lib/google-drive-api.mjs";

const FOLDER_MIME_TYPE = "application/vnd.google-apps.folder";
const MAX_FOLDER_DEPTH = 40;
const MAX_FILE_BYTES = 4_000_000;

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

// No se devuelve contenido activo con su MIME original desde el dominio de MILLA.
// La futura interfaz puede crear una vista previa local solo para estos formatos.
function previewType(type, bytes) {
    if (type === "application/pdf" && bytes.subarray(0, 5).toString() === "%PDF-") return type;
    if (type === "image/png" && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return type;
    if (type === "image/jpeg" && bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return type;
    if (type === "image/gif" && ["GIF87a", "GIF89a"].includes(bytes.subarray(0, 6).toString())) return type;
    if (type === "image/webp" && bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP") return type;
    return "";
}

function disposition(name) {
    const safe = Buffer.from(String(name || "documento").replace(/[\u0000-\u001f\u007f/\\]/gu, "_").slice(0, 200), "utf8").toString("utf8");
    const ascii = safe.replace(/[^a-zA-Z0-9 ._-]/g, "_").trim() || "documento";
    const encoded = encodeURIComponent(safe).replace(/['()*]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase());
    return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

async function readFile(context, id) {
    const query = new URLSearchParams({ fields: "id,name,mimeType,trashed,parents,size,version,capabilities(canDownload)" });
    try {
        return await googleDriveRequest(context, `/files/${encodeURIComponent(id)}?${query}`);
    } catch (error) {
        if (error.status === 404) return null;
        throw error;
    }
}

async function validateFile(context, file, id, root) {
    if (file?.id !== id || file.trashed !== false || !Array.isArray(file.parents) ||
        file.parents.length !== 1 || !isDriveId(file.parents[0]) ||
        !(await readFolderPath(context, file.parents[0], root))) {
        return jsonError("El documento no está disponible dentro de MILLA_DOCUMENTOS.", 403);
    }
    if (typeof file.mimeType !== "string" || file.mimeType.startsWith("application/vnd.google-apps.")) {
        return jsonError("Este tipo de elemento todavía no admite descarga desde MILLA.", 415);
    }
    if (file.capabilities?.canDownload !== true) return jsonError("Google Drive no permite descargar este documento.", 403);
    if (typeof file.size !== "string" || !/^\d+$/.test(file.size) || Number(file.size) > MAX_FILE_BYTES) {
        return jsonError("Este documento supera el límite de descarga de 4 MB o no tiene tamaño disponible.", 413);
    }
    return null;
}

async function readBytes(response, expected) {
    const reader = response.body?.getReader();
    if (!reader) throw new Error("MEDIA_INVALID");
    const chunks = [];
    let total = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.byteLength;
            if (total > MAX_FILE_BYTES || total > expected) {
                await reader.cancel().catch(() => {});
                throw new Error("MEDIA_SIZE_CHANGED");
            }
            chunks.push(Buffer.from(value));
        }
        if (total !== expected) throw new Error("MEDIA_SIZE_CHANGED");
        return Buffer.concat(chunks, total);
    } finally {
        reader.releaseLock();
    }
}

export default async (request, context) => {
    try {
        if (request.method !== "POST") return jsonError("Método no permitido.", 405);
        try { verifyRequestOrigin(request); } catch { return jsonError("Origen de solicitud no permitido.", 403); }
        const user = await getCurrentUser();
        if (!user) return jsonError("Debes iniciar sesión.", 401);
        if (!Array.isArray(user.roles) || !user.roles.includes("admin")) return jsonError("No tienes permisos para descargar documentos.", 403);
        if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") || "")) return jsonError("Solicitud no válida.", 415);
        const input = await request.json().catch(() => null);
        const fileId = input?.fileId;
        if (!isDriveId(fileId)) return jsonError("Identificador de documento no válido.", 400);

        const store = getGoogleDriveStore(context);
        const connection = await store.get("connection", { type: "json", consistency: "strong" });
        if (!connection?.connected) return jsonError("Google Drive todavía no está conectado.", 409);
        const configuredOwner = (process.env.GOOGLE_DRIVE_OWNER_EMAIL || "").trim().toLowerCase();
        const savedOwner = (connection.ownerEmail || connection.email || "").trim().toLowerCase();
        if (!configuredOwner || configuredOwner !== savedOwner) return jsonError("La cuenta responsable no coincide con la conexión guardada.", 409);
        if (!isDriveId(connection.rootFolderId)) return jsonError("Primero debes preparar el almacenamiento de MILLA.", 409);
        const root = await readFolder(context, connection.rootFolderId);
        if (root?.id !== connection.rootFolderId || root.mimeType !== FOLDER_MIME_TYPE || root.trashed !== false) {
            return jsonError("La carpeta principal no está disponible.", 409);
        }
        const file = await readFile(context, fileId);
        const invalid = await validateFile(context, file, fileId, root);
        if (invalid) return invalid;

        // URL fija, sin redirecciones ni credenciales expuestas al cliente.
        const accessToken = await getGoogleDriveAccessToken(context);
        const media = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`, {
            headers: { Authorization: `Bearer ${accessToken}` },
            redirect: "error",
            signal: AbortSignal.timeout(20000)
        });
        if (!media.ok) {
            await media.body?.cancel().catch(() => {});
            if (media.status === 403 || media.status === 404) return jsonError("Google Drive no permite descargar este documento.", 403);
            if (media.status === 429) return jsonError("Google Drive está recibiendo demasiadas solicitudes. Intenta nuevamente.", 429);
            return jsonError("Google Drive no pudo entregar el documento.", 502);
        }
        const bytes = await readBytes(media, Number(file.size));
        // Revalidar pertenencia y versión antes de entregar el contenido.
        const latestRoot = await readFolder(context, root.id);
        if (latestRoot?.id !== root.id || latestRoot.trashed !== false || latestRoot.mimeType !== FOLDER_MIME_TYPE) return jsonError("La carpeta principal no está disponible.", 409);
        const latest = await readFile(context, fileId);
        const latestInvalid = await validateFile(context, latest, fileId, latestRoot);
        if (latestInvalid) return latestInvalid;
        if (typeof file.version !== "string" || latest.version !== file.version || latest.size !== file.size) return jsonError("El documento cambió durante la descarga. Actualiza el listado e intenta nuevamente.", 409);
        const headers = {
            "Content-Type": "application/octet-stream",
            "Content-Length": String(bytes.length),
            "X-Milla-File-Size": String(bytes.length),
            "X-Milla-File-SHA256": createHash("sha256").update(bytes).digest("hex"),
            "Content-Disposition": disposition(file.name),
            "Cache-Control": "private, no-store, max-age=0",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "sandbox; default-src 'none'",
            "Cross-Origin-Resource-Policy": "same-origin"
        };
        const preview = previewType(file.mimeType, bytes);
        if (preview) headers["X-Milla-Preview-Type"] = preview;
        // Entregar en bloques pequeños después de todas las validaciones.
        // No se realiza ninguna solicitud adicional a Google Drive.
        let offset = 0;
        const body = new ReadableStream({
            pull(controller) {
                if (offset < bytes.length) {
                    const end = Math.min(offset + 64 * 1024, bytes.length);
                    controller.enqueue(bytes.subarray(offset, end));
                    offset = end;
                }
                if (offset === bytes.length) controller.close();
            }
        });
        console.info("MILLA descarga preparada:", bytes.length, "bytes");
        return new Response(body, { status: 200, headers });
    } catch (error) {
        console.error("Error descargando documento MILLA:", error.status || "DOWNLOAD_FAILED");
        if (error.message === "GOOGLE_DRIVE_NOT_CONNECTED" || error.message === "GOOGLE_DRIVE_OWNER_MISMATCH" || error.message === "GOOGLE_DRIVE_REAUTH_REQUIRED") return jsonError("Revisa la autorización de la conexión central de Google Drive.", 409);
        if (error.message === "MEDIA_SIZE_CHANGED") return jsonError("El documento cambió durante la descarga o supera el límite. Actualiza el listado.", 409);
        if (error.status === 403 || error.status === 404) return jsonError("El documento no está disponible o Google Drive rechazó el acceso.", 403);
        if (error.status === 429) return jsonError("Google Drive está recibiendo demasiadas solicitudes. Intenta nuevamente.", 429);
        return jsonError("No fue posible descargar el documento.", 500);
    }
};
