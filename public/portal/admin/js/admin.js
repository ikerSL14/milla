
const sidebar = document.getElementById("sidebar");
const menuToggle = document.getElementById("menu-toggle");
const sidebarOverlay = document.getElementById("sidebar-overlay");

const currentDate = document.getElementById("current-date");
const welcomeText = document.querySelector(".welcome-section p");
const adminName = document.querySelector(".user-info strong");
const userAvatar = document.querySelector(".user-avatar");

// ==========================================
// FECHA ACTUAL
// ==========================================

function updateDate() {
    const today = new Date();

    currentDate.textContent = today.toLocaleDateString("es-MX", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric"
    });
}

// ==========================================
// MENÚ RESPONSIVE
// ==========================================

function openSidebar() {
    sidebar.classList.add("open");
    sidebarOverlay.classList.add("visible");
}

function closeSidebar() {
    sidebar.classList.remove("open");
    sidebarOverlay.classList.remove("visible");
}

menuToggle.addEventListener("click", () => {
    if (sidebar.classList.contains("open")) {
        closeSidebar();
    } else {
        openSidebar();
    }
});

sidebarOverlay.addEventListener("click", closeSidebar);

window.addEventListener("resize", () => {
    if (window.innerWidth > 850) {
        closeSidebar();
    }
});

// ==========================================
// VERIFICACIÓN DE SESIÓN
// ==========================================

async function verifyAdminAccess() {
    try {
        const response = await fetch("/.netlify/functions/session", {
            method: "GET",
            credentials: "same-origin",
            cache: "no-store",
            headers: {
                Accept: "application/json"
            }
        });

        // No existe una sesión válida.
        if (response.status === 401) {
            window.location.replace("/portal/");
            return;
        }

        if (!response.ok) {
            throw new Error(
                "El servidor no pudo verificar los permisos."
            );
        }

        const result = await response.json();

        if (!result.authenticated || !result.user) {
            window.location.replace("/portal/");
            return;
        }

        const roles = Array.isArray(result.user.roles)
            ? result.user.roles
            : [];

        // El usuario está autenticado, pero no es administrador.
        if (!roles.includes("admin")) {
            window.location.replace("/portal/");
            return;
        }

        // ======================================
        // ACCESO ADMINISTRATIVO AUTORIZADO
        // ======================================

        const email = result.user.email || "Administrador";

        adminName.textContent = email;

        userAvatar.textContent = email
            .charAt(0)
            .toUpperCase();

        welcomeText.textContent =
            "Administra los usuarios, documentos y recursos del portal privado de MILLA.";

        document.body.classList.add("admin-authorized");

        console.log("Acceso administrativo verificado:", email);

    } catch (error) {
        console.error("Error verificando acceso administrativo:", error);

        welcomeText.textContent =
            "No fue posible verificar tus permisos. Recarga la página o intenta nuevamente.";

        welcomeText.style.color = "#c45151";
    }
}

// ==========================================
// MÓDULOS EN DESARROLLO
// ==========================================

document.querySelectorAll("[data-section]").forEach(link => {
    link.addEventListener("click", event => {
        event.preventDefault();

        const section = link.dataset.section;

        const names = {
            users: "Usuarios y permisos",
            documents: "Documentos",
            categories: "Categorías",
            settings: "Configuración"
        };

        console.info(
            `El módulo "${names[section]}" está pendiente de desarrollo.`
        );

        closeSidebar();
    });
});

// ==========================================
// INICIALIZACIÓN
// ==========================================

updateDate();
verifyAdminAccess();
