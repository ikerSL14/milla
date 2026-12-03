
import { getStore } from "@netlify/blobs";

export function getGoogleDriveStore(context) {
    const deployContext =
        context?.deploy?.context ||
        process.env.CONTEXT;

    const allowedContexts = [
        "production",
        "branch-deploy",
        "deploy-preview",
        "dev"
    ];

    if (!allowedContexts.includes(deployContext)) {
        throw new Error(
            "No se pudo determinar el contexto de despliegue de Netlify."
        );
    }

    const storeName = `milla-google-drive-${deployContext}`;

    return getStore(storeName);
}
