import { randomUUID } from "node:crypto";
import {  verifyRequestOrigin } from "@netlify/identity";
import { getCurrentUser } from "./lib/current-user.mjs";
import { getGoogleDriveStore } from "./lib/google-drive-store.mjs";
import { googleDriveRequest } from "./lib/google-drive-api.mjs";

const FOLDER_MIME_TYPE = "application/vnd.google-apps.folder";
const MAX_FOLDER_DEPTH = 40;
const MAX_NAME_LENGTH = 200;
const MAX_FILE_BYTES = 4_000_000;
const MAX_REQUEST_BYTES = MAX_FILE_BYTES + 65_536;

// El navegador envía FormData con exactamente un folderId y un archivo.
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
                await reader.cancel().catch(() => {});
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

function safeMimeType(value) {
    // Evita inyección en cabeceras y creación de objetos nativos/atajos de Drive.
    const type = typeof value === "string" ? value.toLowerCase() : "";
    if (!/^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/.test(type) ||
        type.startsWith("application/vnd.google-apps.")) {
        return "application/octet-stream";
    }
    return type;
}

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
            return jsonError("No tienes permisos para subir archivos.", 403);
        }

        const parsed = await readUploadForm(request);
        if (parsed.error) return jsonError(parsed.error, parsed.status);
        const { form } = parsed;
        if (Array.from(form.keys()).length !== 2 ||
            form.getAll("folderId").length !== 1 || form.getAll("file").length !== 1) {
            return jsonError("Envía un solo archivo y una carpeta de destino.", 400);
        }
        const folderId = form.get("folderId");
        const file = form.get("file");
        if (!isDriveId(folderId)) {
            return jsonError("Identificador de carpeta no válido.", 400);
        }
        if (!file || typeof file === "string" || typeof file.arrayBuffer !== "function") {
            return jsonError("Selecciona un archivo.", 400);
        }
        const fileName = file.name;
        if (typeof fileName !== "string" || !fileName.trim() || fileName.length > MAX_NAME_LENGTH ||
            /[\u0000-\u001f\u007f/\\]/u.test(fileName) ||
            fileName === "." || fileName === "..") {
            return jsonError("El nombre del archivo no es válido (máximo 200 caracteres).", 400);
        }
        if (!file.size) return jsonError("El archivo está vacío.", 400);
        if (file.size > MAX_FILE_BYTES) {
            return jsonError("El archivo supera el límite de 4 MB.", 413);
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

        const breadcrumbs = await readFolderPath(context, folderId, root);
        if (!breadcrumbs) {
            return jsonError("La carpeta no está disponible dentro de MILLA_DOCUMENTOS.", 403);
        }
        // El destino ya fue verificado. Solo se usa una URL fija de Google;
        // el token nunca se devuelve al navegador.
        const mimeType = safeMimeType(file.type);
        const bytes = Buffer.from(await file.arrayBuffer());
        const boundary = `milla_${randomUUID().replaceAll("-", "")}`;
        const metadata = JSON.stringify({ name: fileName, mimeType, parents: [folderId] });
        const multipart = Buffer.concat([
            Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`),
            Buffer.from(`--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`),
            bytes,
            Buffer.from(`\r\n--${boundary}--\r\n`)
        ]);
        const query = new URLSearchParams({
            uploadType: "multipart",
            fields: "id,name,mimeType,parents,trashed,size,modifiedTime"
        });
        const uploaded = await googleDriveRequest(
            context,
            `https://www.googleapis.com/upload/drive/v3/files?${query.toString()}`,
            {
                method: "POST",
                headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
                body: multipart
            }
        );
        if (!isDriveId(uploaded?.id) || uploaded.trashed !== false ||
            !Array.isArray(uploaded.parents) || uploaded.parents.length !== 1 ||
            uploaded.parents[0] !== folderId || uploaded.name !== fileName ||
            Number(uploaded.size) !== bytes.length ||
            typeof uploaded.mimeType !== "string" ||
            uploaded.mimeType.startsWith("application/vnd.google-apps.")) {
            return jsonError("No se pudo confirmar la subida. Actualiza el listado antes de volver a intentar.", 502);
        }
        return json({
            success: true,
            file: {
                id: uploaded.id,
                name: uploaded.name,
                mimeType: uploaded.mimeType,
                isFolder: false,
                size: uploaded.size,
                modifiedTime: uploaded.modifiedTime ?? null
            }
        }, 201);
    } catch (error) {
        console.error("Error subiendo archivo de MILLA:", error.status || "UPLOAD_FAILED");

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
            return jsonError("Google Drive rechazó la subida del archivo.", 400);
        }
        if (error.status === 429) {
            return jsonError("Google Drive está recibiendo demasiadas solicitudes. Intenta nuevamente.", 429);
        }

        return jsonError("No fue posible subir el archivo. Actualiza el listado antes de volver a intentar.", 500);
    }
};
