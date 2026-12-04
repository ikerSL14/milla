import { createHash } from "node:crypto";

export const PUBLICATION_KEY = "millaVisibility";
export const REVISION_KEY = "millaPublishedRevision";
export const PUBLISHED_VALUE = "members";
export const MAX_PUBLICATION_BYTES = 4_000_000;

// La autorización se vincula a la raíz, archivo y revisión de contenido.
export function publicationFingerprint(file, rootId) {
    if (typeof rootId !== "string" || !rootId || typeof file?.id !== "string" ||
        !file.id || typeof file.headRevisionId !== "string" || !file.headRevisionId) return null;
    return createHash("sha256").update(JSON.stringify([rootId, file.id, file.headRevisionId])).digest("hex");
}

export function isPublishable(file, rootId) {
    return file?.trashed === false && typeof file.mimeType === "string" &&
        !!file.mimeType && !file.mimeType.startsWith("application/vnd.google-apps.") &&
        typeof file.size === "string" && /^\d+$/.test(file.size) &&
        Number(file.size) > 0 && Number(file.size) <= MAX_PUBLICATION_BYTES &&
        file.capabilities?.canDownload === true && !!publicationFingerprint(file, rootId);
}

// Este predicado NO sustituye la comprobación de ascendencia ni del rol.
export function isPublished(file, rootId) {
    return isPublishable(file, rootId) &&
        file.appProperties?.[PUBLICATION_KEY] === PUBLISHED_VALUE &&
        file.appProperties?.[REVISION_KEY] === publicationFingerprint(file, rootId);
}

export function publicationFields(file, rootId) {
    return {
        published: isPublished(file, rootId),
        canPublish: isPublishable(file, rootId) && file.capabilities?.canEdit === true,
        version: typeof file.version === "string" ? file.version : null
    };
}
