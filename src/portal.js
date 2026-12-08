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
// Reutilizamos el enlace existente sin cambiar el HTML ni su estilo.
const dashboardButton = document.getElementById("admin-dashboard-button");

function showError(message) {
    statusMessage.textContent = message;
}

function hidePanelLink() {
    if (dashboardButton) {
        dashboardButton.hidden = true;
        dashboardButton.removeAttribute("href");
    }
}

function showPanelLink(path, label) {
    if (dashboardButton) {
        dashboardButton.href = path;
        dashboardButton.textContent = label;
        dashboardButton.hidden = false;
    }
}

async function verifyServerSession() {
    const response = await fetch("/.netlify/functions/session", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
        headers: { Accept: "application/json" }
    });
    if (response.status === 401) return { authenticated: false };
    if (!response.ok) throw new Error("No fue posible verificar la sesión.");
    return await response.json();
}

let initializing = false;
async function initializePortal() {
    if (initializing) return;
    initializing = true;
    hidePanelLink();
    loginSection.hidden = true;
    sessionSection.hidden = true;
    userEmail.textContent = "";
    showError("");

    try {
        const currentUrl = new URL(window.location.href);
        // Un cierre de sesión no debe procesar un callback OAuth residual.
        if (currentUrl.searchParams.get("logout") === "1") {
            await logout();
            currentUrl.searchParams.delete("logout");
            window.history.replaceState({}, "", currentUrl.pathname + currentUrl.search);
            loginSection.hidden = false;
            return;
        }

        const authCallback = await handleAuthCallback();
        const result = await verifyServerSession();
        if (result.authenticated !== true) {
            loginSection.hidden = false;
            return;
        }
        if (!result.user || typeof result.user.email !== "string") {
            throw new Error("Respuesta de sesión no válida.");
        }
        const roles = Array.isArray(result.user.roles) ? result.user.roles : [];
        sessionSection.hidden = false;
        userEmail.textContent = result.user.email;

        if (roles.includes("admin")) {
            if (authCallback?.type === "oauth") {
                window.location.replace("/portal/admin/");
                return;
            }
            showPanelLink("/portal/admin/", "Ir a mi panel");
            sessionMessage.textContent = "Identidad verificada. Tu perfil de administrador está activo.";
            return;
        }
        if (roles.includes("member")) {
            if (authCallback?.type === "oauth") {
                window.location.replace("/portal/colaborador/");
                return;
            }
            showPanelLink("/portal/colaborador/", "Ir a mis documentos");
            sessionMessage.textContent = "Identidad verificada. Tu perfil de colaborador está activo.";
            return;
        }
        sessionMessage.textContent = "Tu identidad fue reconocida, pero todavía no tienes permisos asignados. Contacta al administrador de MILLA.";
    } catch (error) {
        console.error("Error en el portal:", error);
        hidePanelLink();
        sessionSection.hidden = true;
        userEmail.textContent = "";
        loginSection.hidden = false;
        showError("No fue posible verificar tu sesión. Intenta nuevamente.");
    } finally {
        initializing = false;
    }
}

loginButton.addEventListener("click", async () => {
    loginButton.disabled = true;
    loginButton.querySelector("span").textContent = "Conectando con Google...";
    showError("");
    try {
        await oauthLogin("google");
    } catch (error) {
        // La versión instalada de Identity lanza este mensaje al redirigir.
        if (error?.message === "Redirecting to OAuth provider") return;
        console.error("Error al iniciar sesión:", error);
        loginButton.disabled = false;
        loginButton.querySelector("span").textContent = "Continuar con Google";
        showError("No fue posible iniciar sesión con Google.");
    }
});

logoutButton.addEventListener("click", async () => {
    logoutButton.disabled = true;
    hidePanelLink();
    try {
        await logout();
        window.location.replace("/portal/");
    } catch (error) {
        console.error("Error al cerrar sesión:", error);
        logoutButton.disabled = false;
        showError("No fue posible cerrar la sesión. Intenta nuevamente.");
    }
});

// Revalida la sesión si el navegador restaura la página desde su caché de navegación.
window.addEventListener("pageshow", (event) => {
    if (event.persisted) {
        loginButton.disabled = false;
        loginButton.querySelector("span").textContent = "Continuar con Google";
        logoutButton.disabled = false;
        initializePortal();
    }
});

initializePortal();
