
import {
    createCipheriv,
    createDecipheriv,
    randomBytes
} from "node:crypto";

function getEncryptionKey() {
    const value = process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;

    if (!value || !/^[a-f0-9]{64}$/i.test(value)) {
        throw new Error(
            "GOOGLE_TOKEN_ENCRYPTION_KEY no está configurada correctamente."
        );
    }

    return Buffer.from(value, "hex");
}

export function encryptToken(token) {
    if (!token) {
        throw new Error("No hay token para cifrar.");
    }

    const key = getEncryptionKey();
    const iv = randomBytes(12);

    const cipher = createCipheriv("aes-256-gcm", key, iv);

    const encrypted = Buffer.concat([
        cipher.update(token, "utf8"),
        cipher.final()
    ]);

    return {
        version: 1,
        iv: iv.toString("base64"),
        tag: cipher.getAuthTag().toString("base64"),
        data: encrypted.toString("base64")
    };
}

export function decryptToken(encryptedToken) {
    if (!encryptedToken || encryptedToken.version !== 1) {
        throw new Error("Formato de token cifrado no válido.");
    }

    const key = getEncryptionKey();

    const decipher = createDecipheriv(
        "aes-256-gcm",
        key,
        Buffer.from(encryptedToken.iv, "base64")
    );

    decipher.setAuthTag(
        Buffer.from(encryptedToken.tag, "base64")
    );

    const decrypted = Buffer.concat([
        decipher.update(
            Buffer.from(encryptedToken.data, "base64")
        ),
        decipher.final()
    ]);

    return decrypted.toString("utf8");
}
