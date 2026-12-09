import {  verifyRequestOrigin } from "@netlify/identity";
import { getCurrentUser } from "./lib/current-user.mjs";
import { getGoogleDriveStore } from "./lib/google-drive-store.mjs";
import { googleDriveRequest } from "./lib/google-drive-api.mjs";

import { isVerifiedConnection } from "./lib/google-drive-connection.mjs";

const ROOT_FOLDER_NAME = "MILLA_DOCUMENTOS";
const FOLDER_MIME_TYPE = "application/vnd.google-apps.folder";

function jsonError(message, status) {
    return Response.json({ success: false, error: message }, { status });
}

export default async (request, context) => {
    try {
        if (request.method !== "POST") {
            return jsonError("Método no permitido.", 405);
        }

        await verifyRequestOrigin(request);

        const user = await getCurrentUser();
        if (!user) return jsonError("Debes iniciar sesión.", 401);

        if (!Array.isArray(user.roles) || !user.roles.includes("admin")) {
            return jsonError("No tienes permisos para inicializar los documentos.", 403);
        }

        const store = getGoogleDriveStore(context);
        const connection = await store.get("connection", {
            type: "json",
            consistency: "strong"
        });

        if (!isVerifiedConnection(connection)) {
            return jsonError("Google Drive todavía no está conectado.", 409);
        }

        const configuredOwner = (process.env.GOOGLE_DRIVE_OWNER_EMAIL || "")
            .trim()
            .toLowerCase();
        const savedOwner = (connection.ownerEmail || connection.email || "")
            .trim()
            .toLowerCase();

        if (!configuredOwner || configuredOwner !== savedOwner) {
            return jsonError("La cuenta responsable de Google Drive no coincide con la configuración.", 409);
        }

        // Si ya existe un ID guardado, confirmamos que siga siendo una carpeta válida.
        if (connection.rootFolderId) {
            try {
                const existing = await googleDriveRequest(
                    context,
                    `/files/${encodeURIComponent(connection.rootFolderId)}?fields=id,name,mimeType,trashed`
                );

                if (
                    existing?.id &&
                    existing.mimeType === FOLDER_MIME_TYPE &&
                    existing.trashed !== true
                ) {
                    return Response.json({
                        success: true,
                        created: false,
                        folder: {
                            id: existing.id,
                            name: existing.name
                        }
                    });
                }
            } catch (error) {
                if (error.status !== 404) throw error;
            }
        }

        // Busca una carpeta raíz creada previamente por esta aplicación.
        const query = new URLSearchParams({
            q: `name = '${ROOT_FOLDER_NAME}' and mimeType = '${FOLDER_MIME_TYPE}' and trashed = false and 'root' in parents`,
            pageSize: "100",
            fields: "files(id,name,mimeType,trashed),nextPageToken"
        });

        const listing = await googleDriveRequest(
            context,
            `/files?${query.toString()}`
        );

        if (!Array.isArray(listing.files) || listing.nextPageToken || listing.files.length > 1) return jsonError("Hay varias carpetas posibles o el listado no es completo. Revisa el Drive antes de continuar.", 409);
        let folder = listing.files[0] || null;
        let created = false;

        if (!folder) {
            folder = await googleDriveRequest(context, "/files?fields=id,name,mimeType", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    name: ROOT_FOLDER_NAME,
                    mimeType: FOLDER_MIME_TYPE
                })
            });
            created = true;
        }

        if (!folder?.id) {
            throw new Error("GOOGLE_DRIVE_ROOT_FOLDER_CREATE_FAILED");
        }

        const latest = await store.getWithMetadata("connection", { type: "json", consistency: "strong" });
        if (!latest?.etag || !isVerifiedConnection(latest.data) || latest.data.connectionId !== connection.connectionId || (latest.data.rootFolderId && latest.data.rootFolderId !== connection.rootFolderId && latest.data.rootFolderId !== folder.id)) return jsonError("La conexión cambió. Actualiza e intenta nuevamente.", 409);
        const saved = await store.setJSON("connection", {
            ...latest.data,
            rootFolderId: folder.id,
            rootFolderName: ROOT_FOLDER_NAME,
            rootFolderCreatedAt: created
                ? new Date().toISOString()
                : (latest.data.rootFolderCreatedAt || null)
        }, { onlyIfMatch: latest.etag });
        if (!saved.modified) return jsonError("La conexión cambió. Actualiza e intenta nuevamente.", 409);

        return Response.json({
            success: true,
            created,
            folder: {
                id: folder.id,
                name: folder.name || ROOT_FOLDER_NAME
            }
        });

    } catch (error) {
        console.error("Error inicializando carpeta raíz de MILLA:", error.message);

        if (error.status === 403) {
            return jsonError("Google Drive rechazó el acceso. Revisa los permisos de la conexión.", 403);
        }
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

        return jsonError("No fue posible preparar la carpeta principal de MILLA_DOCUMENTOS.", 500);
    }
};
