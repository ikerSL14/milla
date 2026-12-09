import { createHash } from "node:crypto";
import {  verifyRequestOrigin } from "@netlify/identity";
import { getCurrentUser } from "./lib/current-user.mjs";
import { getGoogleDriveStore } from "./lib/google-drive-store.mjs";
import { googleDriveRequest, getGoogleDriveAccessToken } from "./lib/google-drive-api.mjs";

import { isPublished, MAX_PUBLICATION_BYTES } from "./lib/drive-publication.mjs";

const FOLDER_MIME_TYPE = "application/vnd.google-apps.folder";
const MAX_FOLDER_DEPTH = 40;
const MAX_FILE_BYTES = MAX_PUBLICATION_BYTES;
const TIME_BUDGET_MS = 24_000;
const unavailable = () => jsonError("El documento no está disponible. Actualiza el listado.", 404);

function json(data, status = 200) {
    return Response.json(data, {
        status,
        headers: { "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" }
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

async function readFolder(drive, id) {
    const query = new URLSearchParams({
        fields: "id,name,mimeType,trashed,parents"
    });
    try {
        return await drive(
            `/files/${encodeURIComponent(id)}?${query.toString()}`
        );
    } catch (error) {
        if ([403, 404].includes(error.status)) return null;
        throw error;
    }
}

// Recorre los padres hasta la raíz guardada, sin confiar en datos del cliente.
// Los accesos por atajos, carpetas eliminadas y rutas ambiguas se rechazan.
async function readFolderPath(drive, folderId, root) {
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

        const folder = await readFolder(drive, currentId);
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

async function readFile(drive, id) {
    const query = new URLSearchParams({ fields: "id,name,mimeType,trashed,parents,size,version,headRevisionId,appProperties,md5Checksum,sha256Checksum,capabilities(canDownload)" });
    try {
        return await drive(`/files/${encodeURIComponent(id)}?${query}`);
    } catch (error) {
        if ([403, 404].includes(error.status)) return null;
        throw error;
    }
}

async function validateFile(drive, file, id, root) {
    return file?.id === id && id !== root.id && isPublished(file, root.id) &&
        typeof file.name === "string" && !!file.name &&
        typeof file.version === "string" && /^\d+$/.test(file.version) &&
        Array.isArray(file.parents) && file.parents.length === 1 &&
        isDriveId(file.parents[0]) && !!(await readFolderPath(drive, file.parents[0], root));
}

function isMember(user) {
    return Array.isArray(user?.roles) && user.roles.includes("member") && !user.roles.includes("admin");
}

function checksumMatches(file, bytes, sha256) {
    // Comprobar los hashes de Google cuando existen; nunca servir contenido sin
    // un checksum de origen. SHA-256 tiene prioridad; MD5 es compatibilidad.
    const hasSha = typeof file.sha256Checksum === "string" && /^[a-f0-9]{64}$/i.test(file.sha256Checksum);
    const hasMd5 = typeof file.md5Checksum === "string" && /^[a-f0-9]{32}$/i.test(file.md5Checksum);
    if (hasSha && sha256 !== file.sha256Checksum.toLowerCase()) return false;
    if (hasMd5 && createHash("md5").update(bytes).digest("hex") !== file.md5Checksum.toLowerCase()) return false;
    return hasSha || hasMd5;
}

async function currentRootId(context) {
    const connection = await getGoogleDriveStore(context).get("connection", { type: "json", consistency: "strong" });
    const owner = (process.env.GOOGLE_DRIVE_OWNER_EMAIL || "").trim().toLowerCase();
    const saved = (connection?.ownerEmail || connection?.email || "").trim().toLowerCase();
    return connection?.connected && owner && owner === saved && isDriveId(connection.rootFolderId) ? connection.rootFolderId : null;
}

function validRoot(root, id) {
    return root?.id === id && root.mimeType === FOLDER_MIME_TYPE && root.trashed === false;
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

export default async function memberDownload(request, context) {
    try {
        if (request.method !== "POST") return jsonError("Método no permitido.", 405);
        try { await verifyRequestOrigin(request); } catch { return jsonError("Origen de solicitud no permitido.", 403); }
        const user = await getCurrentUser();
        if (!user) return jsonError("Debes iniciar sesión.", 401);
        if (!isMember(user)) return jsonError("No tienes permisos para descargar documentos.", 403);
        if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") || "")) return jsonError("Solicitud no válida.", 415);
        const input = await request.json().catch(() => null);
        const fileId = input?.fileId;
        if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some(k => k !== "fileId") || !isDriveId(fileId)) {
            return jsonError("Identificador de documento no válido.", 400);
        }
        const deadline = Date.now() + TIME_BUDGET_MS;
        const signal = () => {
            const remaining = deadline - Date.now();
            if (remaining <= 0) throw new Error("MEMBER_DOWNLOAD_LIMIT");
            return AbortSignal.timeout(remaining);
        };
        const drive = path => googleDriveRequest(context, path, { signal: signal() });
        const rootId = await currentRootId(context);
        if (!rootId) return jsonError("El repositorio no está disponible. Contacta al administrador.", 409);
        const root = await readFolder(drive, rootId);
        if (!validRoot(root, rootId)) return jsonError("El repositorio no está disponible. Contacta al administrador.", 409);
        const file = await readFile(drive, fileId);
        if (!await validateFile(drive, file, fileId, root)) return unavailable();

        // No confiar en rutas, URLs, tamaños, MIME o revisiones enviados por el navegador.
        const accessToken = await getGoogleDriveAccessToken(context);
        const media = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`, {
            headers: { Authorization: `Bearer ${accessToken}` },
            redirect: "error", signal: signal()
        });
        if (media.status !== 200) {
            await media.body?.cancel().catch(() => {});
            if ([403, 404].includes(media.status)) return unavailable();
            if (media.status === 429) return jsonError("El repositorio está ocupado. Intenta nuevamente.", 429);
            return jsonError("No fue posible recuperar el documento.", 502);
        }
        const bytes = await readBytes(media, Number(file.size));
        const sha256 = createHash("sha256").update(bytes).digest("hex");
        if (!checksumMatches(file, bytes, sha256)) return jsonError("No fue posible verificar la integridad del documento. Intenta nuevamente.", 409);

        // Sin caché de autorización: volver a leer conexión, raíz, revisión y padres.
        if (await currentRootId(context) !== rootId) return unavailable();
        const latestRoot = await readFolder(drive, rootId);
        if (!validRoot(latestRoot, rootId)) return unavailable();
        const latest = await readFile(drive, fileId);
        if (!await validateFile(drive, latest, fileId, latestRoot)) return unavailable();
        if (latest.version !== file.version || latest.headRevisionId !== file.headRevisionId ||
            latest.size !== file.size || !checksumMatches(latest, bytes, sha256)) {
            return jsonError("El documento cambió durante la descarga. Actualiza el listado.", 409);
        }
        // Última lectura de metadatos tras recorrer los padres; reduce la ventana
        // de carrera si se retira la publicación durante esas consultas.
        const finalFile = await readFile(drive, fileId);
        if (finalFile?.id !== fileId || !isPublished(finalFile, rootId) || finalFile.version !== latest.version ||
            finalFile.headRevisionId !== latest.headRevisionId || finalFile.size !== latest.size ||
            !checksumMatches(finalFile, bytes, sha256)) return unavailable();
        if (Date.now() >= deadline) throw new Error("MEMBER_DOWNLOAD_LIMIT");
        const headers = {
            "Content-Type": "application/octet-stream",
            "Content-Length": String(bytes.length),
            "X-Milla-File-Size": String(bytes.length),
            "X-Milla-File-SHA256": sha256,
            "Content-Disposition": disposition(finalFile.name),
            "Cache-Control": "private, no-store, max-age=0",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "sandbox; default-src 'none'",
            "Cross-Origin-Resource-Policy": "same-origin"
        };
        const preview = previewType(finalFile.mimeType, bytes);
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
        return new Response(body, { status: 200, headers });
    } catch (error) {
        console.error("Error descargando documento de colaborador MILLA.", error?.name, error?.status);
        if (["AbortError", "TimeoutError"].includes(error?.name) || error?.message === "MEMBER_DOWNLOAD_LIMIT") return jsonError("La descarga tardó demasiado. Intenta nuevamente.", 503);
        if (["GOOGLE_DRIVE_NOT_CONNECTED", "GOOGLE_DRIVE_OWNER_MISMATCH", "GOOGLE_DRIVE_REAUTH_REQUIRED"].includes(error?.message)) return jsonError("El repositorio no está disponible. Contacta al administrador.", 409);
        if (error?.message === "MEDIA_SIZE_CHANGED") return jsonError("El documento cambió durante la descarga. Actualiza el listado.", 409);
        if ([403, 404].includes(error?.status)) return unavailable();
        if (error?.status === 429) return jsonError("El repositorio está ocupado. Intenta nuevamente.", 429);
        return jsonError("No fue posible descargar el documento.", 500);
    }
}
