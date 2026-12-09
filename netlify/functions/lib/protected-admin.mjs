// La cuenta institucional protegida debe ser la misma en todos los contextos
// que comparten el directorio Identity. No depende del propietario de Drive.
export function protectedAdminEmail() {
    const email = (process.env.MILLA_PROTECTED_ADMIN_EMAIL || "").trim().toLowerCase();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

export function isProtectedAdmin(user, email = protectedAdminEmail()) {
    return Boolean(email && typeof user?.email === "string" &&
        user.email.trim().toLowerCase() === email);
}
