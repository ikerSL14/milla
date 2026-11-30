
import {
    oauthLogin,
    handleAuthCallback,
    logout
} from "@netlify/identity";

const loginSection = document.getElementById("login-section");
const sessionSection = document.getElementById("session-section");
const loginButton = document.getElementById("google-login");
const logoutButton = document.getElementById("logout-button");

const statusMessage = document.getElementById("status-message");
const userEmail = document.getElementById("user-email");
const sessionMessage = document.getElementById("session-message");
const adminDashboardButton = document.getElementById("admin-dashboard-button");

function showError(message) {
    statusMessage.textContent = message;
}

async function verifyServerSession() {
    const response = await fetch("/.netlify/functions/session", {
        method: "GET",
        credentials: "same-origin",
        headers: {
            Accept: "application/json"
        }
    });

    if (response.status === 401) {
        return { authenticated: false };
    }

    if (!response.ok) {
        throw new Error("No fue posible verificar la sesión.");
    }

    return await response.json();
}

async function initializePortal() {
    try {
        // Detecta si llegamos desde el botón de cerrar sesión del dashboard.
        const currentUrl = new URL(window.location.href);

        if (currentUrl.searchParams.get("logout") === "1") {
            await logout();

            // Limpia el parámetro para evitar repetir el cierre de sesión.
            currentUrl.searchParams.delete("logout");

            window.history.replaceState(
                {},
                "",
                currentUrl.pathname + currentUrl.search + currentUrl.hash
            );
        }

        // Procesa el regreso de Google OAuth.
        const authCallback = await handleAuthCallback();

        // El servidor comprueba la identidad y los permisos.
        const result = await verifyServerSession();

        if (!result.authenticated) {
            loginSection.hidden = false;
            sessionSection.hidden = true;

            if (adminDashboardButton) {
                adminDashboardButton.hidden = true;
            }

            return;
        }

        const roles = Array.isArray(result.user.roles)
            ? result.user.roles
            : [];

        loginSection.hidden = true;
        sessionSection.hidden = false;

        userEmail.textContent = result.user.email;

        // Administradores.
        if (roles.includes("admin")) {

            // Redirige únicamente después de un nuevo inicio con Google.
            if (authCallback?.type === "oauth") {
                window.location.replace("/portal/admin/");
                return;
            }

            // Si regresó desde el dashboard, permanece en el portal.
            if (adminDashboardButton) {
                adminDashboardButton.hidden = false;
            }

            sessionMessage.textContent =
                "Identidad verificada. Tu perfil de administrador está activo.";

            return;
        }

        // Colaboradores.
        if (roles.includes("member")) {
            if (adminDashboardButton) {
                adminDashboardButton.hidden = true;
            }

            sessionMessage.textContent =
                "Identidad verificada. Tu perfil de colaborador está activo. Estamos preparando tu espacio de descargas.";

            return;
        }

        // Usuarios sin rol asignado.
        if (adminDashboardButton) {
            adminDashboardButton.hidden = true;
        }

        sessionMessage.textContent =
            "Tu identidad fue reconocida, pero todavía no tienes permisos asignados. Contacta al administrador de MILLA.";

    } catch (error) {
        console.error("Error en el portal:", error);

        showError(
            "No fue posible verificar tu sesión. Intenta nuevamente."
        );
    }
}

loginButton.addEventListener("click", async () => {
    loginButton.disabled = true;

    loginButton.querySelector("span").textContent =
        "Conectando con Google...";

    statusMessage.textContent = "";

    try {
        await oauthLogin("google");

    } catch (error) {
        console.error("Error al iniciar sesión:", error);

        loginButton.disabled = false;

        loginButton.querySelector("span").textContent =
            "Continuar con Google";

        showError("No fue posible iniciar sesión con Google.");
    }
});

logoutButton.addEventListener("click", async () => {
    try {
        await logout();
        window.location.replace("/portal/");

    } catch (error) {
        console.error("Error al cerrar sesión:", error);
        showError("No fue posible cerrar la sesión.");
    }
});

initializePortal();
