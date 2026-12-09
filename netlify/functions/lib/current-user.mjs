import { getUser, admin } from "@netlify/identity";

function roleOf(user) {
    const roles = Array.isArray(user?.roles) ? user.roles : [];
    return roles.includes("admin") ? "admin" : roles.includes("member") ? "member" : null;
}

// No confiar únicamente en roles de un JWT emitido antes de una revocación.
// No elevar privilegios de una sesión antigua: exigir coincidencia de ambos roles.
export async function getCurrentUser() {
    const session = await getUser();
    if (typeof session?.id !== "string" || !session.id) return null;
    let live;
    try {
        live = await admin.getUser(session.id);
    } catch (error) {
        if (Number(error?.status ?? error?.statusCode) === 404) return null;
        // Fallar cerrado sin propagar detalles del proveedor.
        throw new Error("IDENTITY_LIVE_LOOKUP_FAILED");
    }
    if (!live || live.id !== session.id) return null;
    const sessionRole = roleOf(session);
    const liveRole = roleOf(live);
    return {
        id: live.id,
        email: live.email || "",
        roles: sessionRole && sessionRole === liveRole ? [liveRole] : []
    };
}
