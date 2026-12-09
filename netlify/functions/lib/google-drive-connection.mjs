export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
export const normalizeEmail = value => typeof value === "string" ? value.trim().toLowerCase() : "";
export const configuredOwner = () => normalizeEmail(process.env.GOOGLE_DRIVE_OWNER_EMAIL);
export const isVerifiedConnection = c => Boolean(
    c?.connected === true && c.identityVerified === true &&
    typeof c.googleSubject === "string" && c.googleSubject &&
    typeof c.connectionId === "string" && c.connectionId &&
    configuredOwner() && normalizeEmail(c.email) === configuredOwner() &&
    normalizeEmail(c.ownerEmail) === configuredOwner() &&
    process.env.GOOGLE_CLIENT_ID && c.oauthClientId === process.env.GOOGLE_CLIENT_ID &&
    c.refreshToken && typeof c.scope === "string" && c.scope.split(/\s+/).includes(DRIVE_SCOPE)
);
export function oauthRedirect(request) {
    const uri = process.env.GOOGLE_REDIRECT_URI;
    if (!uri) throw new Error("OAUTH_REDIRECT_MISSING");
    const url = new URL(uri);
    if (url.protocol !== "https:" || url.origin !== new URL(request.url).origin ||
        url.pathname !== "/.netlify/functions/drive-oauth-callback" || url.search || url.hash || url.username || url.password) {
        throw new Error("OAUTH_REDIRECT_MISMATCH");
    }
    return url.href;
}
