
/* =========================================
   MILLA — PORTAL ADMINISTRATIVO
   Navegación, sesión y usuarios
========================================= */

/* -----------------------------------------
   ELEMENTOS DEL DOM
----------------------------------------- */

const sidebar = document.getElementById("sidebar");
const menuToggle = document.getElementById("menu-toggle");
const sidebarOverlay = document.getElementById("sidebar-overlay");

const currentDate = document.getElementById("current-date");
const welcomeText = document.querySelector(".welcome-section p");
const adminName = document.querySelector(".user-info strong");
const userAvatar = document.querySelector(".user-avatar");

const usersSection = document.getElementById("users-section");
const usersTableBody = document.getElementById("users-table-body");
const usersTotal = document.getElementById("users-total");
const usersAdmins = document.getElementById("users-admins");
const usersMembers = document.getElementById("users-members");
const usersUnassigned = document.getElementById("users-unassigned");

const dashboardCollaboratorsTotal =
    document.getElementById("total-collaborators");

const dashboardActiveUsers = document.getElementById("dashboard-active-users");
const dashboardDocumentsTotal = document.getElementById("dashboard-documents-total");
const dashboardDocumentsStatus = document.getElementById("dashboard-documents-status");
const dashboardSummaryRefresh = document.getElementById("dashboard-summary-refresh");

const usersResultsCount = document.getElementById("users-results-count");

const usersSearch = document.getElementById("users-search");
const usersRoleFilter = document.getElementById("users-role-filter");
const refreshUsersButton = document.getElementById("refresh-users");
const inviteUserButton = document.getElementById("invite-user-button");

const inviteModal = document.getElementById("inviteModal");
const inviteModalOverlay = document.getElementById("inviteModalOverlay");
const closeInviteModalButton = document.getElementById("closeInviteModal");
const cancelInviteButton = document.getElementById("cancelInvite");
const inviteUserForm = document.getElementById("inviteUserForm");
const inviteNameInput = document.getElementById("inviteName");
const inviteEmailInput = document.getElementById("inviteEmail");
const inviteRoleSelect = document.getElementById("inviteRole");
const inviteFeedback = document.getElementById("inviteFeedback");
const submitInviteButton = document.getElementById("submitInvite");

const usersFeedback = document.getElementById("users-feedback");


/* -----------------------------------------
   GOOGLE DRIVE — ELEMENTOS DEL DOM
----------------------------------------- */

const driveStatusBadge =
    document.getElementById("drive-status-badge");

const driveConnectionTitle =
    document.getElementById("drive-connection-title");

const driveConnectionEmail =
    document.getElementById("drive-connection-email");

const driveRefreshButton =
    document.getElementById("drive-refresh-button");

const driveInitButton =
    document.getElementById("drive-init-button");

const driveFeedback =
    document.getElementById("drive-feedback");


const breadcrumbTitle = document.querySelector(".breadcrumb strong");

/* -----------------------------------------
   ESTADO
----------------------------------------- */

let allUsers = [];
let usersLoaded = false;
let isLoadingUsers = false;
let currentView = "dashboard";
let dashboardCountBusy = false;
let dashboardCountPending = false;
let dashboardCountDirty = false;
let adminVerified = false;

/* -----------------------------------------
   FECHA DEL DASHBOARD
----------------------------------------- */

function updateDate() {
    if (!currentDate) return;

    const today = new Date();

    currentDate.textContent = today.toLocaleDateString("es-MX", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric"
    });
}

/* -----------------------------------------
   SIDEBAR RESPONSIVE
----------------------------------------- */

function openSidebar() {
    sidebar?.classList.add("open");
    sidebarOverlay?.classList.add("visible");
}

function closeSidebar() {
    sidebar?.classList.remove("open");
    sidebarOverlay?.classList.remove("visible");
}

menuToggle?.addEventListener("click", () => {
    if (sidebar?.classList.contains("open")) {
        closeSidebar();
    } else {
        openSidebar();
    }
});

sidebarOverlay?.addEventListener("click", closeSidebar);

window.addEventListener("resize", () => {
    if (window.innerWidth > 850) {
        closeSidebar();
    }
});

/* -----------------------------------------
   MENSAJES DEL MÓDULO DE USUARIOS
----------------------------------------- */

function showUsersFeedback(message, type = "success") {
    if (!usersFeedback) return;

    usersFeedback.textContent = message;
    usersFeedback.classList.add("visible");
    usersFeedback.classList.toggle("error", type === "error");
}

function clearUsersFeedback() {
    if (!usersFeedback) return;

    usersFeedback.textContent = "";
    usersFeedback.classList.remove("visible", "error");
}


/* -----------------------------------------
   GOOGLE DRIVE — ESTADO Y CONEXIÓN
----------------------------------------- */

function showDriveFeedback(message, type = "success") {
    if (!driveFeedback) return;

    driveFeedback.textContent = message;
    driveFeedback.classList.toggle("error", type === "error");
    driveFeedback.hidden = false;
}

function setDriveConnectionState(connected, email = "") {
    if (driveStatusBadge) {
        driveStatusBadge.className = connected
            ? "drive-status-badge is-connected"
            : "drive-status-badge is-disconnected";

        driveStatusBadge.textContent = connected
            ? "Conectado"
            : "Sin conexión";
    }

    if (driveConnectionTitle) {
        driveConnectionTitle.textContent = connected
            ? "Cuenta de Google conectada"
            : "Cuenta de almacenamiento";
    }

    if (driveConnectionEmail) {
        driveConnectionEmail.textContent = connected
            ? email
            : "Todavía no se ha conectado Google Drive.";
    }
    if (driveRefreshButton) {
        driveRefreshButton.hidden = !connected;
    }

    if (driveInitButton) {
        driveInitButton.hidden = !connected;
    }
}

async function loadDriveStatus() {
    if (driveStatusBadge) {
        driveStatusBadge.textContent = "Consultando conexión...";
    }

    try {
        const response = await fetch(
            "/.netlify/functions/drive-status",
            {
                method: "GET",
                credentials: "same-origin",
                cache: "no-store",
                headers: {
                    Accept: "application/json"
                }
            }
        );

        if (response.status === 401) {
            window.location.replace("/portal/");
            return;
        }

        if (!response.ok) {
            throw new Error("No fue posible consultar Google Drive.");
        }

        const result = await response.json();

        if (!result.success) {
            throw new Error(
                result.error || "Respuesta no válida del servidor."
            );
        }

        setDriveConnectionState(
            Boolean(result.connected),
            result.email || ""
        );
        if (result.reauthorizationRequired) {
            showDriveFeedback("La conexión anterior necesita una autorización verificada de la cuenta responsable.", "error");
        }

    } catch (error) {
        console.error("Error consultando Google Drive:", error);

        if (driveStatusBadge) {
            driveStatusBadge.textContent = "Estado no disponible";
            driveStatusBadge.className = "drive-status-badge is-disconnected";
        }

        showDriveFeedback(
            "No fue posible consultar la conexión con Google Drive.",
            "error"
        );
    }
}

async function initializeDriveRoot() {
    if (!driveInitButton) return;

    const originalText = driveInitButton.textContent;
    driveInitButton.disabled = true;
    driveInitButton.textContent = "Preparando...";

    try {
        const response = await fetch("/.netlify/functions/drive-root", {
            method: "POST",
            credentials: "same-origin",
            cache: "no-store",
            headers: { Accept: "application/json" }
        });

        if (response.status === 401) {
            window.location.replace("/portal/");
            return;
        }

        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.success) {
            throw new Error(result.error || "No fue posible preparar el almacenamiento.");
        }

        showDriveFeedback(
            result.created
                ? `Se creó la carpeta ${result.folder.name} en el Drive central.`
                : `El almacenamiento ${result.folder.name} ya está preparado.`,
            "success"
        );
        driveInitButton.textContent = "Almacenamiento preparado";
        void loadDashboardDocumentCount();
    } catch (error) {
        console.error("Error preparando Google Drive:", error);
        showDriveFeedback(
            error.message || "No fue posible preparar el almacenamiento.",
            "error"
        );
        driveInitButton.disabled = false;
        driveInitButton.textContent = originalText;
    }
}

function handleDriveCallbackStatus() {
    const params = new URLSearchParams(window.location.search);
    const status = params.get("drive");

    if (!status) return;

    const messages = {
        connected: {
            text: "¡Google Drive se conectó correctamente!",
            type: "success"
        },
        cancelled: {
            text: "Se canceló la autorización de Google Drive.",
            type: "error"
        },
        invalid: {
            text: "La respuesta de autorización no es válida.",
            type: "error"
        },
        expired: {
            text: "La autorización expiró. Intenta conectar nuevamente.",
            type: "error"
        },
        "configuration-error": {
            text: "Falta configurar las credenciales de Google.",
            type: "error"
        },
        "session-mismatch": { text: "Inicia sesión como la cuenta responsable y vuelve a conectar Drive.", type: "error" },
        "owner-mismatch": { text: "La cuenta de Google seleccionada no es la cuenta responsable autorizada. No se cambió la conexión.", type: "error" },
        "identity-error": { text: "No se pudo verificar la identidad de Google. Intenta nuevamente.", type: "error" },
        "connection-changed": { text: "La conexión cambió durante la autorización. Actualiza e intenta nuevamente.", type: "error" },
        "token-error": {
            text: "Google no pudo completar la autorización.",
            type: "error"
        },
        "refresh-token-missing": {
            text: "Google no proporcionó el permiso de conexión persistente. Intenta autorizar nuevamente.",
            type: "error"
        },
        error: {
            text: "Ocurrió un error al conectar Google Drive.",
            type: "error"
        }
    };

    const message = messages[status];

    if (message) {
        showDriveFeedback(message.text, message.type);
    }

    params.delete("drive");

    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete("drive");

    window.history.replaceState(
        {},
        document.title,
        cleanUrl.pathname + cleanUrl.search + cleanUrl.hash
    );
}


/* -----------------------------------------
   GOOGLE DRIVE — EVENTOS
----------------------------------------- */

driveRefreshButton?.addEventListener(
    "click",
    loadDriveStatus
);

driveInitButton?.addEventListener(
    "click",
    initializeDriveRoot
);

/* -----------------------------------------
   MODAL DE INVITACIÓN
----------------------------------------- */

function showInviteFeedback(message, type = "success") {
    if (!inviteFeedback) return;

    inviteFeedback.textContent = message;
    inviteFeedback.classList.toggle("error", type === "error");
    inviteFeedback.hidden = false;
}

function clearInviteFeedback() {
    if (!inviteFeedback) return;

    inviteFeedback.textContent = "";
    inviteFeedback.classList.remove("error");
    inviteFeedback.hidden = true;
}

function openInviteModal() {
    if (!inviteModal) return;

    clearInviteFeedback();
    inviteModal.hidden = false;
    document.body.style.overflow = "hidden";

    inviteNameInput?.focus();
}

function closeInviteModal() {
    if (!inviteModal) return;

    inviteModal.hidden = true;
    document.body.style.overflow = "";

    inviteUserForm?.reset();
    clearInviteFeedback();

    if (submitInviteButton) {
        submitInviteButton.disabled = false;
        submitInviteButton.textContent = "Enviar invitación";
    }
}

// Abrir modal
inviteUserButton?.addEventListener("click", openInviteModal);

// Cerrar mediante X
closeInviteModalButton?.addEventListener("click", closeInviteModal);

// Cerrar mediante Cancelar
cancelInviteButton?.addEventListener("click", closeInviteModal);

// Cerrar al pulsar fuera del contenido
inviteModalOverlay?.addEventListener("click", closeInviteModal);

// Cerrar con Escape
document.addEventListener("keydown", event => {
    if (event.key === "Escape" && inviteModal && !inviteModal.hidden) {
        closeInviteModal();
    }
});


/* -----------------------------------------
   NAVEGACIÓN ENTRE VISTAS
----------------------------------------- */

const viewTitles = {
    dashboard: "Dashboard",
    users: "Usuarios y permisos",
    documents: "Documentos"
};

function showView(view) {
    if (!viewTitles[view]) return;
    if (currentView === "documents" && view !== "documents" && (uploadDialog.open || accessDialog.open || renameDialog.open || replaceDialog.open || moveDialog.open || trashDialog.open || visibilityDialog.open)) return;

    // Vistas disponibles: Dashboard, Usuarios y Documentos.
    if (!["dashboard", "users", "documents"].includes(view)) {
        console.info(`El módulo "${viewTitles[view]}" está pendiente de desarrollo.`);
        return;
    }

    if (currentView === "documents" && view !== "documents") {
        leaveDocuments();
        dashboardCountDirty = true;
    }
    const previousView = currentView;
    currentView = view;

    document.querySelectorAll("[data-admin-view]").forEach(section => {
        section.hidden = section.dataset.adminView !== view;
    });

    document.querySelectorAll(".sidebar .nav-item[data-section]").forEach(link => {
        link.classList.toggle("active", link.dataset.section === view);
    });

    if (breadcrumbTitle) {
        breadcrumbTitle.textContent = viewTitles[view];
    }

    if (view === "dashboard") {
        closeSidebar();
        if (dashboardCountDirty) void loadDashboardDocumentCount();
    }

    if (view === "users") {
        closeSidebar();

        if (!usersLoaded) {
            loadUsers();
        }
    }

    if (view === "documents") {
        closeSidebar();
        if (previousView !== "documents") loadDocuments();
    }
}

/* Eventos de navegación */

document.querySelectorAll("[data-section]").forEach(link => {
    link.addEventListener("click", event => {
        event.preventDefault();

        const section = link.dataset.section;

        if (viewTitles[section]) {
            showView(section);
        }
    });
});

/* -----------------------------------------
   FORMATO DE DATOS
----------------------------------------- */

function formatDate(dateValue) {
    if (!dateValue) return "—";

    const date = new Date(dateValue);

    if (Number.isNaN(date.getTime())) {
        return "—";
    }

    return date.toLocaleDateString("es-MX", {
        day: "2-digit",
        month: "short",
        year: "numeric"
    });
}

function getUserRole(user) {
    const roles = Array.isArray(user.roles) ? user.roles : [];

    if (roles.includes("admin")) {
        return {
            key: "admin",
            label: "Administrador"
        };
    }

    if (roles.includes("member")) {
        return {
            key: "member",
            label: "Colaborador"
        };
    }

    return {
        key: "unassigned",
        label: "Sin rol"
    };
}

/* -----------------------------------------
   ACTUALIZAR ESTADÍSTICAS
----------------------------------------- */

function updateUserStats(users) {
    const total = users.length;

    const admins = users.filter(user =>
        getUserRole(user).key === "admin"
    ).length;

    const members = users.filter(user =>
        getUserRole(user).key === "member"
    ).length;

    if (dashboardCollaboratorsTotal) dashboardCollaboratorsTotal.textContent = total;
    const active = users.filter(user => Boolean(user.confirmedAt) &&
        ["admin", "member"].includes(getUserRole(user).key)).length;
    if (dashboardActiveUsers) dashboardActiveUsers.textContent = active;

    const unassigned = users.filter(user =>
        getUserRole(user).key === "unassigned"
    ).length;

    if (usersTotal) usersTotal.textContent = total;
    if (usersAdmins) usersAdmins.textContent = admins;
    if (usersMembers) usersMembers.textContent = members;
    if (usersUnassigned) usersUnassigned.textContent = unassigned;
}

/* -----------------------------------------
   CONSTRUIR ELEMENTOS DE TABLA
   Se utiliza textContent para evitar insertar
   contenido HTML procedente de los usuarios.
----------------------------------------- */

function createCell(content, className = "") {
    const cell = document.createElement("td");

    if (className) {
        cell.className = className;
    }

    if (content instanceof Node) {
        cell.appendChild(content);
    } else {
        cell.textContent = content;
    }

    return cell;
}


function createUserRow(user) {
    const row = document.createElement("tr");
    row.dataset.userId = user.id;

    const email = user.email || "Correo no disponible";
    const name = user.name || "";
    const displayName = name.trim() || "Sin nombre registrado";
    const initial = (name.trim() || email).charAt(0).toUpperCase();

    const role = getUserRole(user);

    // Usuario
    const userCell = document.createElement("div");
    userCell.className = "user-cell";

    const avatar = document.createElement("div");
    avatar.className = "user-cell-avatar";
    avatar.textContent = initial;

    const userInfo = document.createElement("div");
    userInfo.className = "user-cell-info";

    const nameElement = document.createElement("strong");
    nameElement.textContent = displayName;

    const emailElement = document.createElement("span");
    emailElement.textContent = email;

    userInfo.append(nameElement, emailElement);
    userCell.append(avatar, userInfo);

    // Rol actual
    const roleBadge = document.createElement("span");
    roleBadge.className = `user-role ${role.key}`;
    roleBadge.textContent = user.protectedAdmin === true
        ? `${role.label} · Protegido`
        : role.label;

    // Fecha de registro
    const registeredAt = formatDate(user.createdAt);

    // Estado
    const status = document.createElement("span");
    const isConfirmed = Boolean(user.confirmedAt);

    status.className = `user-status ${isConfirmed ? "confirmed" : "pending"}`;
    status.textContent = isConfirmed ? "Confirmada" : "Pendiente";

    // Selector de permisos
    const roleSelect = document.createElement("select");
    roleSelect.className = "user-role-select";
    roleSelect.setAttribute("aria-label", `Cambiar rol de ${email}`);

    const roleOptions = [
        { value: "admin", label: "Administrador" },
        { value: "member", label: "Colaborador" },
        { value: "none", label: "Sin rol" }
    ];

    roleOptions.forEach(optionData => {
        const option = document.createElement("option");
        option.value = optionData.value;
        option.textContent = optionData.label;
        roleSelect.appendChild(option);
    });

    roleSelect.value = role.key === "unassigned" ? "none" : role.key;

    // Botón guardar
    const saveButton = document.createElement("button");
    saveButton.type = "button";
    saveButton.className = "user-role-save";
    saveButton.textContent = "Guardar";

    const actionsContainer = document.createElement("div");
    actionsContainer.className = "user-actions";
    if (user.protectedAdmin === true || user.roleChangesEnabled !== true) {
        const notice = document.createElement("span");
        notice.className = "user-status";
        notice.textContent = user.protectedAdmin === true
            ? "Cuenta protegida"
            : "Cambios de rol bloqueados";
        actionsContainer.append(notice);
    } else {
        actionsContainer.append(roleSelect, saveButton);
    }

    // Construir fila
    row.append(
        createCell(userCell),
        createCell(roleBadge),
        createCell(registeredAt),
        createCell(status),
        createCell(actionsContainer)
    );

    return row;
}


/* -----------------------------------------
   BUSCADOR Y FILTROS
----------------------------------------- */

function filterUsers() {
    const searchTerm = (usersSearch?.value || "")
        .trim()
        .toLowerCase();

    const selectedRole = usersRoleFilter?.value || "all";

    const filteredUsers = allUsers.filter(user => {
        const email = (user.email || "").toLowerCase();
        const name = (user.name || "").toLowerCase();

        const matchesSearch =
            name.includes(searchTerm) ||
            email.includes(searchTerm);

        const matchesRole =
            selectedRole === "all" ||
            getUserRole(user).key === selectedRole;

        return matchesSearch && matchesRole;
    });

    renderUsers(filteredUsers);
}

/* -----------------------------------------
   MOSTRAR USUARIOS
----------------------------------------- */

function renderUsers(users) {
    if (!usersTableBody) return;

    usersTableBody.replaceChildren();

    if (users.length === 0) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");

        cell.colSpan = 5;
        cell.className = "users-table-message";
        cell.textContent = allUsers.length === 0
            ? "No hay usuarios registrados."
            : "No se encontraron usuarios con esos criterios.";

        row.appendChild(cell);
        usersTableBody.appendChild(row);
    } else {
        const fragment = document.createDocumentFragment();

        users.forEach(user => {
            fragment.appendChild(createUserRow(user));
        });

        usersTableBody.appendChild(fragment);
    }

    if (usersResultsCount) {
        usersResultsCount.textContent =
            `${users.length} ${users.length === 1 ? "usuario encontrado" : "usuarios encontrados"}`;
    }
}

/* -----------------------------------------
   CONSULTAR USUARIOS EN EL SERVIDOR
----------------------------------------- */

async function loadUsers(forceRefresh = false) {
    if (isLoadingUsers) return;

    if (usersLoaded && !forceRefresh) {
        filterUsers();
        return;
    }

    isLoadingUsers = true;
    usersLoaded = false;
    if (dashboardCollaboratorsTotal) dashboardCollaboratorsTotal.textContent = "—";
    if (dashboardActiveUsers) dashboardActiveUsers.textContent = "—";
    clearUsersFeedback();

    if (usersTableBody) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");

        cell.colSpan = 5;
        cell.className = "users-table-message";
        cell.textContent = "Consultando usuarios...";

        row.appendChild(cell);
        usersTableBody.replaceChildren(row);
    }

    if (refreshUsersButton) {
        refreshUsersButton.disabled = true;
        refreshUsersButton.textContent = "Actualizando...";
    }

    try {
        const response = await fetch("/.netlify/functions/admin-users", {
            method: "GET",
            credentials: "same-origin",
            cache: "no-store",
            headers: {
                Accept: "application/json"
            }
        });

        if (response.status === 401) {
            window.location.replace("/portal/");
            return;
        }

        if (response.status === 403) {
            showUsersFeedback(
                "No tienes permisos para consultar el directorio de usuarios.",
                "error"
            );
            return;
        }

        if (!response.ok) {
            throw new Error("El servidor no pudo consultar los usuarios.");
        }

        const result = await response.json();

        if (!result.success || !Array.isArray(result.users)) {
            throw new Error("La respuesta del servidor no tiene el formato esperado.");
        }

        allUsers = result.users;
        usersLoaded = true;

        updateUserStats(allUsers);
        filterUsers();

        showUsersFeedback("Directorio de usuarios actualizado correctamente.");

    } catch (error) {
        console.error("Error cargando usuarios:", error);

        if (usersTableBody) {
            const row = document.createElement("tr");
            const cell = document.createElement("td");

            cell.colSpan = 5;
            cell.className = "users-table-message";
            cell.textContent = "No fue posible cargar los usuarios. Intenta nuevamente.";

            row.appendChild(cell);
            usersTableBody.replaceChildren(row);
        }

        if (usersResultsCount) {
            usersResultsCount.textContent = "No se pudieron consultar los registros.";
        }

        showUsersFeedback(
            "Ocurrió un error al consultar el directorio. Comprueba tu conexión e inténtalo nuevamente.",
            "error"
        );

    } finally {
        isLoadingUsers = false;

        if (refreshUsersButton) {
            refreshUsersButton.disabled = false;
            refreshUsersButton.textContent = "↻ Actualizar";
        }
    }
}

/* -----------------------------------------
   EVENTOS DEL MÓDULO
----------------------------------------- */


/* -----------------------------------------
   ACTUALIZAR PERMISOS DE USUARIOS
----------------------------------------- */

usersTableBody?.addEventListener("click", async event => {
    const saveButton = event.target.closest(".user-role-save");

    if (!saveButton) return;

    const row = saveButton.closest("tr");
    const roleSelect = row?.querySelector(".user-role-select");

    if (!row || !roleSelect) return;

    const userId = row.dataset.userId;
    const role = roleSelect.value;

    if (!userId) return;

    const confirmed = window.confirm(
        `¿Deseas asignar el rol "${role}" a este usuario?`
    );

    if (!confirmed) return;

    saveButton.disabled = true;
    saveButton.textContent = "Guardando...";

    try {
        const response = await fetch(
            "/.netlify/functions/admin-manage-users",
            {
                method: "PATCH",
                credentials: "same-origin",
                headers: {
                    "Content-Type": "application/json",
                    Accept: "application/json"
                },
                body: JSON.stringify({
                    userId,
                    role
                })
            }
        );

        const result = await response.json();

        if (response.status === 401) {
            window.location.replace("/portal/");
            return;
        }

        if (!response.ok || !result.success) {
            throw new Error(
                result.error || "No fue posible actualizar los permisos."
            );
        }

        showUsersFeedback(
            "Permisos actualizados correctamente. Los accesos retirados se validan en las nuevas solicitudes; los nuevos permisos requieren renovar la sesión."
        );

        await loadUsers(true);

    } catch (error) {
        console.error("Error actualizando permisos:", error);

        showUsersFeedback(
            error.message || "Ocurrió un error al actualizar los permisos.",
            "error"
        );

    } finally {
        saveButton.disabled = false;
        saveButton.textContent = "Guardar";
    }
});


usersSearch?.addEventListener("input", filterUsers);
usersRoleFilter?.addEventListener("change", filterUsers);

refreshUsersButton?.addEventListener("click", () => {
    loadUsers(true);
});



/* -----------------------------------------
   ENVIAR INVITACIÓN A NETLIFY IDENTITY
----------------------------------------- */

inviteUserForm?.addEventListener("submit", async event => {
    event.preventDefault();

    const fullName = inviteNameInput?.value.trim();
    const email = inviteEmailInput?.value.trim().toLowerCase();
    const role = inviteRoleSelect?.value;

    // Validar nombre
    if (!fullName) {
        inviteNameInput?.reportValidity();
        return;
    }

    if (fullName.length > 120) {
        showInviteFeedback(
            "El nombre no puede superar los 120 caracteres.",
            "error"
        );
        return;
    }

    // Validar correo
    if (!email || !inviteEmailInput.checkValidity()) {
        inviteEmailInput?.reportValidity();
        return;
    }

    // Validar rol
    if (!["admin", "member"].includes(role)) {
        showInviteFeedback(
            "Selecciona un rol válido.",
            "error"
        );
        return;
    }

    clearInviteFeedback();

    submitInviteButton.disabled = true;
    submitInviteButton.textContent = "Enviando...";

    try {
        const response = await fetch(
            "/.netlify/functions/admin-invite-user",
            {
                method: "POST",
                credentials: "same-origin",
                headers: {
                    "Content-Type": "application/json",
                    Accept: "application/json"
                },
                body: JSON.stringify({
                    fullName,
                    email,
                    role
                })
            }
        );

        const result = await response.json();

        if (response.status === 401) {
            window.location.replace("/portal/");
            return;
        }

        // La invitación pudo enviarse aunque fallara
        // el guardado posterior del nombre o del rol.
        if (result.invitationSent && !result.success) {
            showInviteFeedback(
                result.error ||
                "La invitación fue enviada, pero no se pudieron guardar todos los datos.",
                "error"
            );

            showUsersFeedback(
                `La invitación para ${email} fue enviada, pero falta completar la configuración del usuario.`,
                "error"
            );

            await loadUsers(true);
            return;
        }

        if (!response.ok || !result.success) {
            throw new Error(
                result.error || "No fue posible enviar la invitación."
            );
        }

        const roleLabel = role === "admin"
            ? "Administrador"
            : "Colaborador";

        showInviteFeedback(
            `Invitación enviada correctamente. ${fullName} fue registrado como ${roleLabel}.`
        );

        inviteUserForm.reset();

        showUsersFeedback(
            `Invitación enviada a ${email}. Nombre y rol inicial registrados correctamente.`
        );

        // Actualizar el directorio.
        await loadUsers(true);

    } catch (error) {
        console.error("Error enviando invitación:", error);

        showInviteFeedback(
            error.message ||
            "Ocurrió un error al enviar la invitación.",
            "error"
        );

    } finally {
        submitInviteButton.disabled = false;
        submitInviteButton.textContent = "Enviar invitación";
    }
});


/* -----------------------------------------
   VERIFICAR ACCESO ADMINISTRATIVO
----------------------------------------- */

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

        if (response.status === 401) {
            window.location.replace("/portal/");
            return;
        }

        if (!response.ok) {
            throw new Error("El servidor no pudo verificar los permisos.");
        }

        const result = await response.json();

        if (!result.authenticated || !result.user) {
            window.location.replace("/portal/");
            return;
        }

        const roles = Array.isArray(result.user.roles)
            ? result.user.roles
            : [];

        if (!roles.includes("admin")) {
            window.location.replace("/portal/");
            return;
        }

        const email = result.user.email || "Administrador";

        if (adminName) {
            adminName.textContent = email;
        }

        if (userAvatar) {
            userAvatar.textContent = email.charAt(0).toUpperCase();
        }

        if (welcomeText) {
            welcomeText.textContent =
                "Administra los usuarios, documentos y recursos del portal privado de MILLA.";
        }

        document.body.classList.add("admin-authorized");

        adminVerified = true;
        void loadDashboardDocumentCount();
        await loadUsers();
        await loadDriveStatus();

        handleDriveCallbackStatus();

        console.log("Acceso administrativo verificado:", email);

        } catch (error) {
        console.error("Error verificando acceso administrativo:", error);

        window.location.replace("/portal/");
    }
}

/* -----------------------------------------
   RESUMEN DOCUMENTAL — sin sondeo periódico
----------------------------------------- */

async function loadDashboardDocumentCount() {
    if (!adminVerified || !dashboardDocumentsTotal || !dashboardDocumentsStatus) return;
    if (dashboardCountBusy) {
        dashboardCountPending = true;
        return;
    }
    dashboardCountBusy = true;
    dashboardCountDirty = false;
    dashboardDocumentsTotal.textContent = "—";
    dashboardDocumentsStatus.textContent = "Consultando documentos…";
    if (dashboardSummaryRefresh) dashboardSummaryRefresh.disabled = true;
    try {
        const response = await fetch("/.netlify/functions/drive-summary", {
            method: "POST", credentials: "same-origin", cache: "no-store",
            headers: { Accept: "application/json" }, signal: AbortSignal.timeout(25_000)
        });
        if (response.status === 401) { window.location.replace("/portal/"); return; }
        const result = await response.json().catch(() => null);
        if (!response.ok || result?.success !== true || !Number.isSafeInteger(result.documents) || result.documents < 0) {
            throw new Error(typeof result?.error === "string" ? result.error : "No fue posible consultar el total.");
        }
        dashboardDocumentsTotal.textContent = result.documents.toLocaleString("es-MX");
        dashboardDocumentsStatus.textContent = "Archivos en todas las carpetas";
    } catch (error) {
        dashboardDocumentsStatus.textContent = "Conteo no disponible · Actualiza el resumen";
        console.warn("Resumen documental:", error.message);
    } finally {
        dashboardCountBusy = false;
        if (dashboardSummaryRefresh) dashboardSummaryRefresh.disabled = false;
        if (dashboardCountPending) {
            dashboardCountPending = false;
            if (currentView === "dashboard") void loadDashboardDocumentCount();
            else dashboardCountDirty = true;
        }
    }
}

dashboardSummaryRefresh?.addEventListener("click", () => {
    if (!adminVerified) return;
    void loadUsers(true);
    void loadDashboardDocumentCount();
});

/* -----------------------------------------
   DOCUMENTOS — EXPLORADOR Y CREACIÓN DE CARPETAS
----------------------------------------- */

const documentsPanel = document.getElementById("documents-panel");
const documentsTable = document.getElementById("documents-table-body");
const documentsBreadcrumbs = document.getElementById("documents-breadcrumbs");
const documentsBack = document.getElementById("documents-back");
const documentsRefresh = document.getElementById("documents-refresh");
const documentsMore = document.getElementById("documents-more");
const documentsCount = document.getElementById("documents-count");
const documentsFeedback = document.getElementById("documents-feedback");
const documentsSuccess = document.getElementById("documents-success");
const documentsNewFolder = document.getElementById("documents-new-folder");
const documentsFolderDialog = document.getElementById("documents-folder-dialog");
const documentsFolderForm = document.getElementById("documents-folder-form");
const documentsFolderName = document.getElementById("documents-folder-name");
const documentsFolderLocation = document.getElementById("documents-folder-location");
const documentsFolderFeedback = document.getElementById("documents-folder-feedback");
const documentsFolderClose = document.getElementById("documents-folder-close");
const documentsFolderCancel = document.getElementById("documents-folder-cancel");
const documentsFolderSubmit = document.getElementById("documents-folder-submit");

let documentsCreateTarget = null;
let documentsCreating = false;
let documentsCreateUncertain = false;

let documentsFolderId = null;
let documentsParentId = null;
let documentsPath = [];
let documentsFiles = [];
let documentsNextPage = null;
let documentsRequest = null;

function formatDocumentSize(size) {
    if (size == null || size === "") return "—";
    const bytes = Number(size);
    if (!Number.isFinite(bytes) || bytes < 0) return "—";
    if (bytes < 1024) return `${bytes} B`;
    const units = ["B", "KB", "MB", "GB", "TB", "PB"];
    const unit = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    return `${(bytes / 1024 ** unit).toLocaleString("es-MX", { maximumFractionDigits: 1 })} ${units[unit]}`;
}

function documentType(file) {
    if (file.isFolder) return "Carpeta";
    const types = {
        "application/pdf": "PDF",
        "application/vnd.google-apps.document": "Google Docs",
        "application/vnd.google-apps.spreadsheet": "Google Sheets",
        "application/vnd.google-apps.presentation": "Google Slides",
        "application/vnd.google-apps.shortcut": "Acceso directo",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "Word",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "Excel",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation": "PowerPoint",
        "application/msword": "Word",
        "application/vnd.ms-excel": "Excel",
        "application/zip": "ZIP"
    };
    if (Object.hasOwn(types, file.mimeType)) return types[file.mimeType];
    if (file.mimeType?.startsWith("image/")) return "Imagen";
    if (file.mimeType?.startsWith("video/")) return "Video";
    if (file.mimeType?.startsWith("audio/")) return "Audio";
    if (file.mimeType?.startsWith("text/")) return "Texto";
    return "Archivo";
}

function documentIcon(isFolder) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("aria-hidden", "true");
    svg.classList.add("document-icon");
    if (isFolder) svg.classList.add("is-folder");
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", isFolder
        ? "M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"
        : "M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z M14 3v6h6 M8 13h8 M8 17h8");
    svg.appendChild(path);
    return svg;
}

function showDocumentsMessage(message) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 6;
    cell.className = "users-table-message";
    cell.textContent = message;
    row.appendChild(cell);
    documentsTable.replaceChildren(row);
}

function renderDocumentsPath() {
    documentsBreadcrumbs.replaceChildren();
    if (!documentsPath.length) {
        const label = document.createElement("span");
        label.textContent = "MILLA_DOCUMENTOS";
        documentsBreadcrumbs.appendChild(label);
        return;
    }
    documentsPath.forEach((folder, index) => {
        if (index > 0) {
            const separator = document.createElement("span");
            separator.textContent = "/";
            separator.setAttribute("aria-hidden", "true");
            documentsBreadcrumbs.appendChild(separator);
        }
        const isCurrent = index === documentsPath.length - 1;
        const item = document.createElement(isCurrent ? "span" : "button");
        item.textContent = folder.name;
        if (isCurrent) {
            item.setAttribute("aria-current", "location");
        } else {
            item.type = "button";
            item.addEventListener("click", () => loadDocuments(folder.id));
        }
        documentsBreadcrumbs.appendChild(item);
    });
}

function renderDocuments() {
    if (!documentsFiles.length) {
        showDocumentsMessage(documentsNextPage
            ? "No hay elementos en esta página. Puedes cargar más."
            : "Esta carpeta está vacía.");
        return;
    }
    const rows = document.createDocumentFragment();
    for (const file of documentsFiles) {
        const row = document.createElement("tr");
        const nameCell = document.createElement("td");
        const name = document.createElement(file.isFolder ? "button" : "span");
        name.className = "document-name";
        if (file.isFolder) {
            name.type = "button";
            name.addEventListener("click", () => loadDocuments(file.id));
        }
        const label = document.createElement("span");
        label.textContent = file.name;
        name.append(documentIcon(file.isFolder), label);
        nameCell.appendChild(name);
        row.appendChild(nameCell);
        for (const value of [documentType(file), formatDate(file.modifiedTime), file.isFolder ? "—" : formatDocumentSize(file.size)]) {
            const cell = document.createElement("td");
            cell.textContent = value;
            row.appendChild(cell);
        }
        const visibilityCell = document.createElement("td");
        visibilityCell.appendChild(documentVisibilityControl(file));
        row.appendChild(visibilityCell);
        const actionCell = document.createElement("td");
        const actions = document.createElement("div");
        actions.className = "document-row-actions";
        if (documentAccessAvailable(file)) {
            if (documentPreviewTypes.has(file.mimeType)) actions.appendChild(documentAccessButton(file, true));
            actions.appendChild(documentAccessButton(file, false));
        }
        if (documentRenameAvailable(file)) actions.appendChild(documentRenameButton(file));
        if (documentReplaceAvailable(file)) actions.appendChild(documentReplaceButton(file));
        if (documentMoveAvailable(file)) actions.appendChild(documentActionButton("move", "Mover", file, () => openDocumentMove(file)));
        if (documentTrashAvailable(file)) actions.appendChild(documentActionButton("trash", "Eliminar", file, () => openDocumentTrash(file)));
        if (!actions.childElementCount) {
            const unavailable = document.createElement("span");
            unavailable.textContent = "—";
            if (!file.isFolder) unavailable.title = "No hay acciones disponibles para este archivo.";
            actions.appendChild(unavailable);
        }
        actionCell.appendChild(actions);
        row.appendChild(actionCell);
        rows.appendChild(row);
    }
    documentsTable.replaceChildren(rows);
}

function setDocumentsBusy(busy) {
    busy = busy || uploadBusy || accessDialog.open || renameDialog.open || replaceDialog.open || moveDialog.open || trashDialog.open || visibilityDialog.open;
    uploadButton.disabled = busy || !documentsFolderId || documentsCreating;
    documentsPanel.setAttribute("aria-busy", String(busy));
    documentsRefresh.disabled = busy;
    documentsNewFolder.disabled = busy || !documentsFolderId || documentsCreating;
    documentsBack.disabled = busy || !documentsParentId;
    documentsMore.disabled = busy;
    documentsMore.hidden = !documentsNextPage;
    documentsRefresh.textContent = busy ? "Consultando..." : "↻ Actualizar";
    documentsBreadcrumbs.querySelectorAll("button").forEach(button => { button.disabled = busy; });
    documentsTable.querySelectorAll("button").forEach(button => { button.disabled = busy; });
}

async function loadDocuments(folderId = null, append = false) {
    if (!documentsPanel || currentView !== "documents" || documentsRequest || documentsCreating || documentsFolderDialog.open || uploadDialog.open || accessDialog.open || renameDialog.open || replaceDialog.open || moveDialog.open || trashDialog.open || visibilityDialog.open) return;
    if (append && (!documentsNextPage || folderId !== documentsFolderId)) return;

    const controller = new AbortController();
    documentsRequest = controller;
    const pageToken = append ? documentsNextPage : null;
    documentsSuccess.hidden = true;
    documentsSuccess.textContent = "";
    documentsFeedback.hidden = true;
    documentsFeedback.textContent = "";
    if (!append) {
        documentsFiles = [];
        documentsNextPage = null;
        showDocumentsMessage("Cargando documentos...");
    }
    documentsCount.textContent = append ? "Cargando más elementos..." : "Consultando Google Drive...";
    setDocumentsBusy(true);

    try {
        const response = await fetch("/.netlify/functions/drive-list", {
            method: "POST",
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({ folderId, pageToken })
        });
        if (documentsRequest !== controller) return;
        if (response.status === 401) {
            window.location.replace("/portal/");
            return;
        }
        const result = await response.json().catch(() => ({}));
        if (documentsRequest !== controller) return;
        if (!response.ok || !result.success) {
            throw new Error(typeof result.error === "string" ? result.error : "No fue posible consultar los documentos.");
        }
        if (!result.folder?.id || !Array.isArray(result.breadcrumbs) || !result.breadcrumbs.length || !Array.isArray(result.files)
            || (folderId && result.folder.id !== folderId)
            || (result.nextPageToken && result.nextPageToken === pageToken)) {
            throw new Error("La respuesta del servidor no tiene el formato esperado. Actualiza la carpeta.");
        }
        const files = new Map((append ? documentsFiles : []).map(file => [file.id, file]));
        for (const file of result.files) files.set(file.id, file);
        documentsFolderId = result.folder.id;
        documentsParentId = result.parentFolderId || null;
        documentsPath = result.breadcrumbs;
        documentsFiles = [...files.values()];
        documentsNextPage = result.nextPageToken || null;
        renderDocumentsPath();
        renderDocuments();
        documentsCount.textContent = `${documentsFiles.length} ${documentsFiles.length === 1 ? "elemento" : "elementos"} ${documentsNextPage ? "cargados · Hay más resultados" : "en esta carpeta"}`;
    } catch (error) {
        if (documentsRequest !== controller) return;
        documentsFiles = [];
        documentsNextPage = null;
        documentsFolderId = null;
        documentsParentId = null;
        documentsPath = [];
        renderDocumentsPath();
        showDocumentsMessage("No fue posible cargar los documentos.");
        documentsCount.textContent = "Listado no disponible";
        documentsFeedback.textContent = `${error.message || "Error de conexión."} Pulsa Actualizar para volver a consultar la raíz.`;
        documentsFeedback.hidden = false;
    } finally {
        if (documentsRequest === controller) {
            documentsRequest = null;
            setDocumentsBusy(false);
        }
    }
}

function leaveDocuments() {
    if (accessDialog.open) closeDocumentAccess();
    if (documentsFolderDialog.open && !documentsCreating) closeDocumentsFolderDialog();
    documentsSuccess.hidden = true;
    documentsSuccess.textContent = "";
    documentsRequest?.abort();
    documentsRequest = null;
    documentsFolderId = null;
    documentsParentId = null;
    documentsPath = [];
    documentsFiles = [];
    documentsNextPage = null;
    renderDocumentsPath();
    showDocumentsMessage("Cargando documentos...");
    documentsCount.textContent = "";
    documentsFeedback.hidden = true;
    documentsFeedback.textContent = "";
    setDocumentsBusy(false);
}

documentsBack?.addEventListener("click", () => {
    if (documentsParentId) loadDocuments(documentsParentId);
});
documentsRefresh?.addEventListener("click", () => loadDocuments(documentsFolderId));
documentsMore?.addEventListener("click", () => loadDocuments(documentsFolderId, true));

/* Creación de carpetas en el almacenamiento central */

function setDocumentsFolderFeedback(message, isError = false) {
    documentsFolderFeedback.textContent = message;
    documentsFolderFeedback.classList.toggle("error", isError);
    documentsFolderFeedback.hidden = !message;
}

function setDocumentsCreating(busy) {
    documentsCreating = busy;
    documentsFolderName.disabled = busy || documentsCreateUncertain;
    documentsFolderSubmit.disabled = busy || documentsCreateUncertain;
    documentsFolderClose.disabled = busy;
    documentsFolderCancel.disabled = busy;
    documentsFolderSubmit.textContent = busy ? "Creando..." : "Crear carpeta";
    documentsFolderDialog.setAttribute("aria-busy", String(busy));
    setDocumentsBusy(Boolean(documentsRequest));
}

function openDocumentsFolderDialog() {
    if (currentView !== "documents" || !documentsFolderId || documentsRequest || documentsCreating || documentsFolderDialog.open || uploadDialog.open || accessDialog.open || renameDialog.open || replaceDialog.open || moveDialog.open || trashDialog.open || visibilityDialog.open) return;
    documentsCreateTarget = documentsFolderId;
    documentsCreateUncertain = false;
    documentsFolderForm.reset();
    setDocumentsFolderFeedback("");
    documentsFolderLocation.textContent = documentsPath.map(folder => folder.name).join(" / ");
    setDocumentsCreating(false);
    documentsFolderDialog.showModal();
    documentsFolderName.focus();
}

function closeDocumentsFolderDialog() {
    if (documentsCreating || !documentsFolderDialog.open) return;
    const uncertain = documentsCreateUncertain;
    documentsFolderDialog.close();
    documentsCreateTarget = null;
    documentsCreateUncertain = false;
    documentsFolderForm.reset();
    setDocumentsFolderFeedback("");
    setDocumentsCreating(false);
    if (uncertain && currentView === "documents") {
        documentsFeedback.textContent = "No se pudo confirmar la creación. Actualiza el listado antes de volver a intentarlo para evitar duplicados.";
        documentsFeedback.hidden = false;
        documentsNewFolder.disabled = true;
    }
}

documentsNewFolder?.addEventListener("click", openDocumentsFolderDialog);
documentsFolderClose?.addEventListener("click", closeDocumentsFolderDialog);
documentsFolderCancel?.addEventListener("click", closeDocumentsFolderDialog);
documentsFolderDialog?.addEventListener("cancel", event => {
    event.preventDefault();
    closeDocumentsFolderDialog();
});

documentsFolderForm?.addEventListener("submit", async event => {
    event.preventDefault();
    if (documentsCreating || documentsCreateUncertain || !documentsFolderDialog.open || currentView !== "documents" || documentsRequest || !documentsCreateTarget || documentsCreateTarget !== documentsFolderId) return;
    const name = documentsFolderName.value.trim();
    if (!name || name.length > 200 || /[\u0000-\u001f\u007f/\\]/u.test(name) || name === "." || name === "..") {
        setDocumentsFolderFeedback("Escribe un nombre válido de hasta 200 caracteres, sin barras ni caracteres de control.", true);
        documentsFolderName.focus();
        return;
    }
    const folderId = documentsCreateTarget;
    let createdName = null;
    setDocumentsCreating(true);
    setDocumentsFolderFeedback("Creando carpeta en Google Drive...");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 45000);
    try {
        const response = await fetch("/.netlify/functions/drive-create-folder", {
            method: "POST",
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({ folderId, name })
        });
        if (response.status === 401) {
            window.location.replace("/portal/");
            return;
        }
        const result = await response.json().catch(() => null);
        if (!response.ok || !result?.success || !result.folder?.id || typeof result.folder.name !== "string" || result.folder.isFolder !== true) {
            // Una respuesta incierta no debe provocar una segunda creación automática.
            documentsCreateUncertain = response.status >= 500 || response.ok || !result;
            throw new Error(typeof result?.error === "string" ? result.error : "No se pudo confirmar la creación de la carpeta.");
        }
        createdName = result.folder.name;
    } catch (error) {
        if (error.name === "AbortError" || error instanceof TypeError) documentsCreateUncertain = true;
        const message = error.name === "AbortError" ? "La solicitud tardó demasiado." : (error.message || "Error de conexión.");
        setDocumentsFolderFeedback(documentsCreateUncertain ? `${message} Cierra la ventana y actualiza el listado antes de volver a intentar.` : message, true);
    } finally {
        clearTimeout(timeout);
        setDocumentsCreating(false);
    }
    if (createdName !== null) {
        closeDocumentsFolderDialog();
        if (currentView === "documents" && documentsFolderId === folderId) {
            await loadDocuments(folderId);
            if (currentView === "documents" && (documentsFolderId === folderId || !documentsFolderId)) {
                documentsSuccess.textContent = `Carpeta «${createdName}» creada en Google Drive.${documentsFolderId ? "" : " Actualiza el listado para consultarla."}`;
                documentsSuccess.hidden = false;
                if (!documentsNewFolder.disabled) documentsNewFolder.focus();
            }
        }
    }
});


/* -----------------------------------------
   SUBIDA DE DOCUMENTOS
----------------------------------------- */

const uploadMaxBytes = 4_000_000;
const uploadMaxFiles = 20;
const uploadButton = document.getElementById("documents-upload");
const uploadDialog = document.getElementById("documents-upload-dialog");
const uploadForm = document.getElementById("documents-upload-form");
const uploadLocation = document.getElementById("documents-upload-location");
const uploadInput = document.getElementById("documents-upload-input");
const uploadDrop = document.getElementById("documents-upload-drop");
const uploadChoose = document.getElementById("documents-upload-choose");
const uploadList = document.getElementById("documents-upload-list");
const uploadFeedback = document.getElementById("documents-upload-feedback");
const uploadClose = document.getElementById("documents-upload-close");
const uploadCancel = document.getElementById("documents-upload-cancel");
const uploadSubmit = document.getElementById("documents-upload-submit");
let uploadTarget = null;
let uploadQueue = [];
let uploadBusy = false;
let uploadAttempted = false;

function setUploadFeedback(message, isError = false) {
    uploadFeedback.textContent = message;
    uploadFeedback.classList.toggle("error", isError);
    uploadFeedback.hidden = !message;
}

function renderUploadQueue() {
    uploadList.replaceChildren();
    for (const entry of uploadQueue) {
        const row = document.createElement("li");
        const details = document.createElement("div");
        const name = document.createElement("strong");
        name.textContent = entry.file.name;
        const status = document.createElement("span");
        status.className = `documents-upload-status ${entry.state}`;
        status.textContent = `${formatDocumentSize(entry.file.size)} · ${entry.message}`;
        details.append(name, status);
        row.append(details);
        if (!uploadBusy && !uploadAttempted) {
            const remove = document.createElement("button");
            remove.type = "button";
            remove.className = "invite-cancel";
            remove.textContent = "Quitar";
            remove.setAttribute("aria-label", `Quitar ${entry.file.name}`);
            remove.addEventListener("click", () => {
                uploadQueue = uploadQueue.filter(item => item !== entry);
                renderUploadQueue();
            });
            row.append(remove);
        }
        uploadList.append(row);
    }
    uploadList.hidden = !uploadQueue.length;
    uploadChoose.disabled = uploadBusy || uploadAttempted;
    uploadInput.disabled = uploadBusy || uploadAttempted;
    uploadSubmit.disabled = uploadBusy || uploadAttempted || !uploadQueue.length;
    uploadSubmit.hidden = uploadAttempted && !uploadBusy;
    uploadSubmit.textContent = uploadBusy ? "Subiendo..." : "Subir archivos";
    uploadCancel.disabled = uploadBusy;
    uploadClose.disabled = uploadBusy;
    uploadCancel.textContent = uploadAttempted ? "Cerrar y actualizar" : "Cancelar";
    uploadDialog.setAttribute("aria-busy", String(uploadBusy));
    uploadDrop.classList.toggle("is-disabled", uploadBusy || uploadAttempted);
}

function addUploadFiles(files) {
    if (!uploadDialog.open || uploadBusy || uploadAttempted) return;
    const problems = [];
    for (const file of files) {
        if (uploadQueue.length >= uploadMaxFiles) {
            problems.push("Máximo 20 archivos por selección.");
            break;
        }
        if (!file.name.trim() || file.name.length > 200 || /[\u0000-\u001f\u007f/\\]/u.test(file.name) || file.name === "." || file.name === "..") {
            problems.push(`${file.name}: nombre no válido.`);
        } else if (!file.size || file.size > uploadMaxBytes) {
            problems.push(`${file.name}: ${file.size ? "supera los 4 MB" : "archivo vacío"}.`);
        } else if (uploadQueue.some(entry => entry.file.name === file.name && entry.file.size === file.size && entry.file.lastModified === file.lastModified)) {
            problems.push(`${file.name}: ya está seleccionado.`);
        } else {
            uploadQueue.push({ file, state: "pending", message: "Pendiente" });
        }
    }
    setUploadFeedback(problems.slice(0, 4).join(" ") + (problems.length > 4 ? ` (${problems.length - 4} avisos adicionales).` : ""), Boolean(problems.length));
    renderUploadQueue();
}

function openUploadDialog() {
    if (currentView !== "documents" || !documentsFolderId || documentsRequest || documentsCreating || documentsFolderDialog.open || uploadDialog.open || accessDialog.open || renameDialog.open || replaceDialog.open || moveDialog.open || trashDialog.open || visibilityDialog.open) return;
    uploadTarget = documentsFolderId;
    uploadQueue = [];
    uploadAttempted = false;
    uploadForm.reset();
    uploadLocation.textContent = documentsPath.map(folder => folder.name).join(" / ");
    setUploadFeedback("");
    renderUploadQueue();
    uploadDialog.showModal();
    uploadChoose.focus();
}

async function closeUploadDialog() {
    if (!uploadDialog.open || uploadBusy) return;
    const folderId = uploadTarget;
    const attempted = uploadAttempted;
    const completed = uploadQueue.filter(entry => entry.state === "done").length;
    const failed = uploadQueue.some(entry => entry.state === "error");
    const uncertain = uploadQueue.some(entry => entry.state === "uncertain");
    uploadDialog.close();
    uploadTarget = null;
    uploadQueue = [];
    uploadAttempted = false;
    uploadForm.reset();
    setUploadFeedback("");
    renderUploadQueue();
    if (attempted && currentView === "documents" && documentsFolderId === folderId) {
        await loadDocuments(folderId);
        if (currentView !== "documents" || (documentsFolderId && documentsFolderId !== folderId)) return;
        if (completed) {
            documentsSuccess.textContent = `${completed} ${completed === 1 ? "archivo subido" : "archivos subidos"} a Google Drive.${documentsFolderId ? "" : " Actualiza el listado para consultarlos."}`;
            documentsSuccess.hidden = false;
        }
        if (failed || uncertain) {
            const warning = uncertain ? "Una subida no pudo confirmarse. Verifica el listado y Google Drive antes de volver a seleccionarla para evitar duplicados." : "La carga se detuvo por un error. Revisa el listado y selecciona únicamente los archivos que falten.";
            documentsFeedback.textContent = [documentsFeedback.textContent, warning].filter(Boolean).join(" ");
            documentsFeedback.hidden = false;
        }
    }
    if (!uploadButton.disabled && currentView === "documents") uploadButton.focus();
}

uploadButton.addEventListener("click", openUploadDialog);
uploadChoose.addEventListener("click", () => uploadInput.click());
uploadInput.addEventListener("change", () => {
    addUploadFiles(uploadInput.files);
    uploadInput.value = "";
});
uploadDrop.addEventListener("dragover", event => {
    event.preventDefault();
    event.dataTransfer.dropEffect = uploadBusy || uploadAttempted ? "none" : "copy";
    uploadDrop.classList.toggle("is-dragging", !uploadBusy && !uploadAttempted);
});
uploadDrop.addEventListener("dragleave", () => uploadDrop.classList.remove("is-dragging"));
uploadDrop.addEventListener("drop", event => {
    event.preventDefault();
    uploadDrop.classList.remove("is-dragging");
    addUploadFiles(event.dataTransfer.files);
});
// No permitir que soltar un archivo fuera del área abra el archivo en esta pestaña.
uploadDialog.addEventListener("dragover", event => event.preventDefault());
uploadDialog.addEventListener("drop", event => event.preventDefault());
uploadClose.addEventListener("click", closeUploadDialog);
uploadCancel.addEventListener("click", closeUploadDialog);
uploadDialog.addEventListener("cancel", event => {
    event.preventDefault();
    closeUploadDialog();
});
window.addEventListener("beforeunload", event => {
    if (uploadBusy) {
        event.preventDefault();
        event.returnValue = "";
    }
});

uploadForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (uploadBusy || uploadAttempted || !uploadDialog.open || !uploadQueue.length || currentView !== "documents" || documentsRequest || documentsCreating || !uploadTarget || uploadTarget !== documentsFolderId) return;
    const folderId = uploadTarget;
    uploadBusy = true;
    uploadAttempted = true;
    setDocumentsBusy(false);
    let completed = 0;
    let stopped = false;
    try {
        for (const entry of uploadQueue) {
            entry.state = "uploading";
            entry.message = "Subiendo...";
            setUploadFeedback(`Subiendo ${completed + 1} de ${uploadQueue.length} archivos a Google Drive...`);
            renderUploadQueue();
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 60000);
            let uncertain = true;
            try {
                const form = new FormData();
                form.append("folderId", folderId);
                form.append("file", entry.file, entry.file.name);
                const response = await fetch("/.netlify/functions/drive-upload", {
                    method: "POST",
                    credentials: "same-origin",
                    cache: "no-store",
                    signal: controller.signal,
                    headers: { Accept: "application/json" },
                    body: form
                });
                const result = await response.json().catch(() => null);
                if (!response.ok || !result?.success || !result.file?.id || result.file.name !== entry.file.name || result.file.isFolder !== false || Number(result.file.size) !== entry.file.size) {
                    uncertain = response.status >= 500 || response.ok || !result;
                    if (response.status === 401) {
                        window.location.replace("/portal/");
                        throw new Error("La sesión ha expirado.");
                    }
                    throw new Error(typeof result?.error === "string" ? result.error : `No fue posible confirmar la subida (HTTP ${response.status}).`);
                }
                entry.state = "done";
                entry.message = "Subido correctamente";
                completed++;
            } catch (error) {
                entry.state = uncertain ? "uncertain" : "error";
                entry.message = `${uncertain ? "Sin confirmar" : "Error"}: ${error.name === "AbortError" ? "La solicitud tardó demasiado." : (error.message || "Error de conexión.")}`;
                stopped = true;
            } finally {
                clearTimeout(timeout);
            }
            if (stopped) break;
        }
    } finally {
        uploadBusy = false;
        setDocumentsBusy(false);
        if (stopped) {
            for (const entry of uploadQueue) {
                if (entry.state === "pending") entry.message = "No enviado";
            }
            setUploadFeedback(`${completed} de ${uploadQueue.length} archivos confirmados. La carga se detuvo; cierra y actualiza antes de volver a seleccionar archivos.`, true);
        } else {
            setUploadFeedback(`${completed} de ${uploadQueue.length} archivos subidos correctamente.`, false);
        }
        renderUploadQueue();
    }
    if (!stopped) await closeUploadDialog();
    else uploadCancel.focus();
});


/* -----------------------------------------
   VISUALIZACIÓN Y DESCARGA DE DOCUMENTOS
----------------------------------------- */

const documentAccessMaxBytes = 4_000_000;
const documentPreviewTypes = new Set([
    "application/pdf", "image/jpeg", "image/png", "image/gif", "image/webp"
]);
const accessDialog = document.getElementById("documents-access-dialog");
const accessTitle = document.getElementById("documents-access-title");
const accessName = document.getElementById("documents-access-name");
const accessFeedback = document.getElementById("documents-access-feedback");
const accessDownload = document.getElementById("documents-access-download");
const accessOpenPdf = document.getElementById("documents-access-open-pdf");
const accessClose = document.getElementById("documents-access-close");
const accessCancel = document.getElementById("documents-access-cancel");
let accessRequest = null;
let accessPendingTab = null;
let accessUrls = [];
let accessUsedUrls = new Set();
let accessRetired = new Map();

function documentAccessAvailable(file) {
    return !file.isFolder && typeof file.mimeType === "string" &&
        !file.mimeType.startsWith("application/vnd.google-apps.") &&
        /^\d+$/.test(String(file.size ?? "")) && Number(file.size) <= documentAccessMaxBytes;
}

// Iconos locales: rutas SVG constantes; los nombres de Drive nunca se insertan como HTML.
function documentActionButton(action, label, file, callback) {
    const paths = {
        open: "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
        download: "M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4",
        rename: "m15 5 4 4M4 20l4-1L21 6l-4-4L4 15z",
        move: "M3 7V5h6l2 2h10v14H3v-8 M2 11h12m-4-4 4 4-4 4",
        trash: "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7",
        replace: "M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z M14 3v6h6 M12 18v-6m-3 3 3-3 3 3"
    };
    const button = document.createElement("button");
    button.type = "button";
    button.className = "document-action-button";
    if (action === "trash") button.classList.add("document-action-danger");
    button.title = label;
    button.setAttribute("aria-label", `${label} ${file.name}`);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    const path = document.createElementNS(svg.namespaceURI, "path");
    path.setAttribute("d", paths[action]);
    svg.append(path);
    button.append(svg);
    button.addEventListener("click", callback);
    return button;
}

function documentAccessButton(file, preview) {
    return documentActionButton(preview ? "open" : "download", preview ? "Visualizar" : "Descargar", file, () => openDocumentAccess(file, preview));
}

function setAccessFeedback(message, error = false) {
    accessFeedback.textContent = message;
    accessFeedback.classList.toggle("error", error);
    accessFeedback.hidden = !message;
}

function createAccessUrl(blob) {
    const url = URL.createObjectURL(blob);
    accessUrls.push(url);
    return url;
}

function closePendingAccessTab() {
    if (accessPendingTab && !accessPendingTab.closed) accessPendingTab.close();
    accessPendingTab = null;
}

function prepareAccessTab() {
    try {
        const tab = window.open("about:blank", "_blank");
        if (!tab) return null;
        tab.opener = null;
        tab.document.title = "MILLA · Abriendo documento";
        tab.document.body.textContent = "Obteniendo documento privado de MILLA...";
        return tab;
    } catch { return null; }
}

function clearDocumentAccess() {
    closePendingAccessTab();
    for (const link of [accessDownload, accessOpenPdf]) {
        link.hidden = true;
        link.removeAttribute("href");
    }
    accessDownload.removeAttribute("download");
    for (const url of accessUrls) {
        if (accessUsedUrls.has(url)) {
            // Dar tiempo al navegador para iniciar una descarga o abrir su visor.
            accessRetired.set(url, setTimeout(() => {
                URL.revokeObjectURL(url);
                accessRetired.delete(url);
            }, 60000));
        } else URL.revokeObjectURL(url);
    }
    accessUrls = [];
    accessUsedUrls.clear();
    accessDialog.setAttribute("aria-busy", "false");
    setAccessFeedback("");
    accessName.textContent = "";
}

function closeDocumentAccess() {
    const controller = accessRequest;
    accessRequest = null;
    controller?.abort();
    clearDocumentAccess();
    if (accessDialog.open) accessDialog.close();
    setDocumentsBusy(Boolean(documentsRequest));
}

function downloadFileName(response, fallback) {
    const disposition = response.headers.get("Content-Disposition") || "";
    const encoded = /(?:^|;)\s*filename\*=UTF-8''([^;]+)/i.exec(disposition);
    let name = fallback;
    if (encoded) {
        try { name = decodeURIComponent(encoded[1]); } catch { /* usar el nombre del listado */ }
    }
    return String(name || "documento").replace(/[\u0000-\u001f\u007f/\\]/gu, "_").trim() || "documento";
}

async function readDocumentBlob(response, expected, expectedHash, onProgress) {
    const reader = response.body?.getReader();
    if (!reader) throw new Error("No se pudo leer el contenido del documento.");
    const chunks = [];
    let size = 0;
    let ended = false;
    try {
        // El tamaño y hash vienen del servidor después de validar el archivo.
        // No esperar EOF cuando ya se ha recibido exactamente ese tamaño.
        while (size < expected) {
            const { done, value } = await reader.read();
            if (done) { ended = true; break; }
            size += value.byteLength;
            if (size > documentAccessMaxBytes) {
                throw new Error("El documento supera el límite de descarga de 4 MB.");
            }
            if (size > expected) {
                throw new Error("El tamaño recibido no coincide con el documento solicitado.");
            }
            chunks.push(value);
            onProgress(size);
        }
        if (size !== expected) throw new Error("La transferencia quedó incompleta. Intenta nuevamente.");
    } finally {
        // No esperar la promesa de cancelación: el intermediario puede no cerrar.
        if (!ended) void reader.cancel().catch(() => {});
        reader.releaseLock();
    }
    const blob = new Blob(chunks, { type: "application/octet-stream" });
    const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
    const actualHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    if (actualHash !== expectedHash) throw new Error("El contenido recibido no coincide con el documento original. Intenta nuevamente.");
    return blob;
}

async function openDocumentAccess(file, preview) {
    if (currentView !== "documents" || !documentsFolderId || documentsRequest || documentsCreating ||
        documentsFolderDialog.open || uploadDialog.open || accessDialog.open || renameDialog.open || replaceDialog.open || moveDialog.open || trashDialog.open || visibilityDialog.open || accessRequest ||
        !documentsFiles.includes(file) || !documentAccessAvailable(file)) return;
    clearDocumentAccess();
    accessTitle.textContent = preview ? "Visualizar documento" : "Descargar documento";
    accessName.textContent = file.name;
    accessDialog.showModal();
    accessClose.focus();
    if (preview) accessPendingTab = prepareAccessTab();
    const controller = new AbortController();
    accessRequest = controller;
    accessDialog.setAttribute("aria-busy", "true");
    setAccessFeedback("Obteniendo documento de Google Drive...");
    setDocumentsBusy(false);
    let received = 0;
    let expected = null;
    let timedOut = false;
    const abortOnTimeout = () => { timedOut = true; controller.abort(); };
    let idleTimeout = setTimeout(abortOnTimeout, 65000);
    const totalTimeout = setTimeout(abortOnTimeout, 120000);
    const resetIdle = () => {
        clearTimeout(idleTimeout);
        idleTimeout = setTimeout(abortOnTimeout, 30000);
    };
    try {
        const response = await fetch("/.netlify/functions/drive-download", {
            method: "POST", credentials: "same-origin", cache: "no-store", signal: controller.signal,
            headers: { "Content-Type": "application/json", Accept: "application/octet-stream, application/json" },
            body: JSON.stringify({ fileId: file.id })
        });
        if (accessRequest !== controller) return;
        if (response.status === 401) {
            closeDocumentAccess();
            window.location.replace("/portal/");
            return;
        }
        if (!response.ok) {
            const result = await response.json().catch(() => null);
            throw new Error(typeof result?.error === "string" ? result.error : "No fue posible obtener el documento.");
        }
        if (response.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/octet-stream") {
            throw new Error("La respuesta del servidor no tiene el formato esperado.");
        }
        const sizeHeader = response.headers.get("X-Milla-File-Size");
        // Compatibilidad con el despliegue anterior mientras se actualiza el frontend.
        const declaredSize = sizeHeader ?? String(file.size);
        if (!/^\d+$/.test(declaredSize) || Number(declaredSize) > documentAccessMaxBytes) {
            throw new Error("El tamaño del documento no es válido o supera el límite de 4 MB.");
        }
        expected = Number(declaredSize);
        const expectedHash = response.headers.get("X-Milla-File-SHA256");
        if (!/^[a-f0-9]{64}$/.test(expectedHash || "")) {
            throw new Error("No se recibió la verificación de integridad. Actualiza MILLA e intenta nuevamente.");
        }
        if (!globalThis.crypto?.subtle) throw new Error("La verificación del documento requiere una conexión segura HTTPS.");
        resetIdle();
        setAccessFeedback(`Recibiendo documento: 0 de ${formatDocumentSize(expected)}...`);
        const blob = await readDocumentBlob(response, expected, expectedHash, size => {
            received = size;
            resetIdle();
            if (accessRequest === controller) {
                setAccessFeedback(size === expected
                    ? "Documento recibido. Verificando integridad..."
                    : `Recibiendo documento: ${formatDocumentSize(size)} de ${formatDocumentSize(expected)} (${Math.floor(size / expected * 100)} %)...`);
            }
        });
        if (accessRequest !== controller || !accessDialog.open) return;
        if (controller.signal.aborted) throw new Error("La solicitud se canceló.");
        const name = downloadFileName(response, file.name);
        accessName.textContent = name;
        accessDownload.href = createAccessUrl(blob);
        accessDownload.download = name;
        accessDownload.hidden = false;
        const type = response.headers.get("X-Milla-Preview-Type");
        if (preview && documentPreviewTypes.has(type)) {
            // Solo formatos pasivos aprobados por el servidor; nunca HTML ni SVG.
            const url = createAccessUrl(blob.slice(0, blob.size, type));
            accessOpenPdf.href = url;
            accessOpenPdf.hidden = false;
            const tab = accessPendingTab;
            if (tab && !tab.closed) {
                try {
                    tab.location.replace(url);
                    accessUsedUrls.add(url);
                    accessPendingTab = null;
                    setAccessFeedback("Documento abierto en otra pestaña. También puedes descargarlo aquí.");
                } catch {
                    closePendingAccessTab();
                    setAccessFeedback("Documento listo. Pulsa Abrir en otra pestaña.");
                }
            } else {
                closePendingAccessTab();
                setAccessFeedback("Documento listo. Pulsa Abrir en otra pestaña.");
            }
        } else if (preview) {
            closePendingAccessTab();
            setAccessFeedback("Este archivo no admite vista previa segura. Puedes descargarlo.");
        } else {
            setAccessFeedback("Documento listo. Si la descarga no comienza, pulsa Descargar.");
            accessDownload.click();
        }
    } catch (error) {
        if (accessRequest !== controller) return;
        closePendingAccessTab();
        const detail = expected === null
            ? "No se recibieron los encabezados del archivo."
            : `Se recibieron ${received.toLocaleString("es-MX")} de ${expected.toLocaleString("es-MX")} bytes (faltan ${Math.max(0, expected - received).toLocaleString("es-MX")}).`;
        setAccessFeedback(timedOut ? `La transferencia tardó demasiado. ${detail} Cierra la ventana e intenta nuevamente.` : (error.message || "Error de conexión."), true);
    } finally {
        clearTimeout(idleTimeout);
        clearTimeout(totalTimeout);
        if (accessRequest === controller) {
            accessRequest = null;
            accessDialog.setAttribute("aria-busy", "false");
            setDocumentsBusy(false);
        }
    }
}

accessClose.addEventListener("click", closeDocumentAccess);
accessCancel.addEventListener("click", closeDocumentAccess);
accessDialog.addEventListener("cancel", event => {
    event.preventDefault();
    closeDocumentAccess();
});
for (const link of [accessDownload, accessOpenPdf]) {
    link.addEventListener("click", () => {
        if (link.hasAttribute("href")) accessUsedUrls.add(link.href);
    });
}
window.addEventListener("pagehide", () => {
    closePendingAccessTab();
    accessRequest?.abort();
    for (const url of accessUrls) URL.revokeObjectURL(url);
    for (const [url, timer] of accessRetired) {
        clearTimeout(timer);
        URL.revokeObjectURL(url);
    }
    accessRetired.clear();
});


/* -----------------------------------------
   RENOMBRAR DOCUMENTOS Y CARPETAS
----------------------------------------- */

const renameDialog = document.getElementById("documents-rename-dialog");
const renameTitle = document.getElementById("documents-rename-title");
const renameOriginal = document.getElementById("documents-rename-original");
const renameForm = document.getElementById("documents-rename-form");
const renameName = document.getElementById("documents-rename-name");
const renameExtension = document.getElementById("documents-rename-extension");
const renameHint = document.getElementById("documents-rename-hint");
const renameFeedback = document.getElementById("documents-rename-feedback");
const renameSubmit = document.getElementById("documents-rename-submit");
const renameCancel = document.getElementById("documents-rename-cancel");
const renameClose = document.getElementById("documents-rename-close");
let renameTarget = null;
let renameBusy = false;
let renameNeedsRefresh = false;

function documentNameExtension(name) {
    const index = name.lastIndexOf(".");
    return index > 0 && index < name.length - 1 ? name.slice(index) : "";
}

function documentRenameAvailable(file) {
    return typeof file.id === "string" && /^[a-zA-Z0-9_-]{1,256}$/.test(file.id) &&
        typeof file.name === "string" && file.name.length > 0 && file.name.length <= 4096 &&
        typeof file.mimeType === "string" && file.mimeType !== "application/vnd.google-apps.shortcut" &&
        file.id !== documentsPath[0]?.id &&
        (file.isFolder || documentNameExtension(file.name).length < 200);
}

function documentRenameButton(file) {
    return documentActionButton("rename", "Renombrar", file, () => openDocumentRename(file));
}

function setRenameFeedback(message, error = false) {
    renameFeedback.textContent = message;
    renameFeedback.classList.toggle("error", error);
    renameFeedback.hidden = !message;
}

function proposedDocumentName() {
    return renameName.value.trim() + (renameTarget?.extension || "");
}

function setRenameBusy(busy) {
    renameBusy = busy;
    renameName.disabled = busy || renameNeedsRefresh;
    renameSubmit.disabled = busy || renameNeedsRefresh || !renameTarget ||
        !renameName.value.trim() || proposedDocumentName() === renameTarget.name;
    renameClose.disabled = busy;
    renameCancel.disabled = busy;
    renameSubmit.textContent = busy ? "Guardando..." : "Guardar cambios";
    renameDialog.setAttribute("aria-busy", String(busy));
    setDocumentsBusy(Boolean(documentsRequest));
}

function openDocumentRename(file) {
    if (currentView !== "documents" || !documentsFolderId || documentsRequest || documentsCreating ||
        documentsFolderDialog.open || uploadDialog.open || accessDialog.open || renameDialog.open || replaceDialog.open || moveDialog.open || trashDialog.open || visibilityDialog.open ||
        !documentsFiles.includes(file) || !documentRenameAvailable(file)) return;
    const extension = file.isFolder ? "" : documentNameExtension(file.name);
    renameTarget = { id: file.id, name: file.name, isFolder: file.isFolder, extension, folderId: documentsFolderId };
    renameNeedsRefresh = false;
    renameTitle.textContent = file.isFolder ? "Renombrar carpeta" : "Renombrar archivo";
    renameOriginal.textContent = file.name;
    renameName.maxLength = 200 - extension.length;
    renameName.value = extension ? file.name.slice(0, -extension.length) : file.name;
    renameExtension.textContent = extension;
    renameExtension.hidden = !extension;
    renameHint.textContent = file.isFolder ? "Máximo 200 caracteres." : "La extensión original se conservará. Máximo 200 caracteres en total.";
    setRenameFeedback("");
    renameDialog.showModal();
    setRenameBusy(false);
    renameName.focus();
    renameName.select();
}

async function closeDocumentRename(savedName = null) {
    if (!renameDialog.open || renameBusy) return;
    const target = renameTarget;
    const refresh = renameNeedsRefresh || savedName !== null;
    renameDialog.close();
    renameTarget = null;
    renameNeedsRefresh = false;
    renameForm.reset();
    renameOriginal.textContent = "";
    renameExtension.textContent = "";
    renameExtension.hidden = true;
    setRenameFeedback("");
    setRenameBusy(false);
    if (refresh && target && currentView === "documents" && documentsFolderId === target.folderId) {
        await loadDocuments(target.folderId);
        if (currentView !== "documents" || (documentsFolderId && documentsFolderId !== target.folderId)) return;
        if (savedName !== null) {
            documentsSuccess.textContent = `Nombre actualizado a «${savedName}» en Google Drive.${documentsFolderId ? "" : " Actualiza el listado para consultarlo."}`;
            documentsSuccess.hidden = false;
        } else {
            documentsFeedback.textContent = [documentsFeedback.textContent, "Verifica el nombre actual en el listado antes de volver a renombrar."].filter(Boolean).join(" ");
            documentsFeedback.hidden = false;
        }
        const button = [...documentsTable.querySelectorAll("button")].find(b => b.getAttribute("aria-label") === `Renombrar ${savedName ?? target.name}`);
        if (button && !button.disabled) button.focus();
        else if (!documentsRefresh.disabled) documentsRefresh.focus();
    }
}

renameName.addEventListener("input", () => setRenameBusy(renameBusy));
renameClose.addEventListener("click", () => closeDocumentRename());
renameCancel.addEventListener("click", () => closeDocumentRename());
renameDialog.addEventListener("cancel", event => {
    event.preventDefault();
    closeDocumentRename();
});
renameForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (!renameDialog.open || renameBusy || renameNeedsRefresh || !renameTarget || documentsRequest ||
        currentView !== "documents" || renameTarget.folderId !== documentsFolderId) return;
    const target = renameTarget;
    const name = proposedDocumentName();
    if (!renameName.value.trim() || name.length > 200 || /[\u0000-\u001f\u007f/\\]/u.test(name) || name === "." || name === "..") {
        setRenameFeedback("Escribe un nombre válido de hasta 200 caracteres, sin barras ni caracteres de control.", true);
        renameName.focus();
        return;
    }
    if (!target.isFolder && documentNameExtension(name) !== target.extension) {
        setRenameFeedback("Conserva la extensión original del archivo.", true);
        renameName.focus();
        return;
    }
    if (name === target.name) return;
    setRenameBusy(true);
    setRenameFeedback("Guardando el nombre en Google Drive...");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 45000);
    let savedName = null;
    try {
        const response = await fetch("/.netlify/functions/drive-rename", {
            method: "POST",
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({ fileId: target.id, name, expectedName: target.name })
        });
        if (response.status === 401) {
            renameNeedsRefresh = true;
            window.location.replace("/portal/");
            return;
        }
        const result = await response.json().catch(() => null);
        if (!response.ok || result?.success !== true || result.file?.id !== target.id || result.file.name !== name || result.file.isFolder !== target.isFolder) {
            renameNeedsRefresh = response.status !== 400 || !result;
            throw new Error(typeof result?.error === "string" ? result.error : "No se pudo confirmar el cambio de nombre.");
        }
        savedName = result.file.name;
    } catch (error) {
        if (error.name === "AbortError" || error instanceof TypeError) renameNeedsRefresh = true;
        const message = error.name === "AbortError" ? "La solicitud tardó demasiado." : (error.message || "Error de conexión.");
        setRenameFeedback(renameNeedsRefresh ? `${message} Cierra la ventana para actualizar el listado.` : message, true);
    } finally {
        clearTimeout(timeout);
        setRenameBusy(false);
    }
    if (savedName !== null) await closeDocumentRename(savedName);
});


/* -----------------------------------------
   REEMPLAZAR CONTENIDO DE DOCUMENTOS
----------------------------------------- */

const replaceDialog = document.getElementById("documents-replace-dialog");
const replaceForm = document.getElementById("documents-replace-form");
const replaceOriginal = document.getElementById("documents-replace-original");
const replaceHint = document.getElementById("documents-replace-hint");
const replaceDrop = document.getElementById("documents-replace-drop");
const replaceChoose = document.getElementById("documents-replace-choose");
const replaceInput = document.getElementById("documents-replace-input");
const replaceSelected = document.getElementById("documents-replace-selected");
const replaceFeedback = document.getElementById("documents-replace-feedback");
const replaceSubmit = document.getElementById("documents-replace-submit");
const replaceCancel = document.getElementById("documents-replace-cancel");
const replaceClose = document.getElementById("documents-replace-close");
let replaceTarget = null;
let replaceFile = null;
let replaceBusy = false;
let replaceAttempted = false;

function documentReplaceAvailable(file) {
    return documentRenameAvailable(file) && !file.isFolder &&
        /^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/i.test(file.mimeType) &&
        !file.mimeType.toLowerCase().startsWith("application/vnd.google-apps.") &&
        typeof file.modifiedTime === "string" && file.modifiedTime.length <= 64 &&
        Number.isFinite(Date.parse(file.modifiedTime));
}

function documentReplaceButton(file) {
    return documentActionButton("replace", "Reemplazar", file, () => openDocumentReplace(file));
}

function setReplaceFeedback(message, error = false) {
    replaceFeedback.textContent = message;
    replaceFeedback.classList.toggle("error", error);
    replaceFeedback.hidden = !message;
}

function renderReplaceState() {
    replaceSelected.textContent = replaceFile ? `${replaceFile.name} · ${formatDocumentSize(replaceFile.size)}` : "";
    replaceSelected.hidden = !replaceFile;
    replaceChoose.disabled = replaceBusy || replaceAttempted;
    replaceInput.disabled = replaceBusy || replaceAttempted;
    replaceDrop.classList.toggle("is-disabled", replaceBusy || replaceAttempted);
    replaceSubmit.disabled = replaceBusy || replaceAttempted || !replaceFile;
    replaceSubmit.textContent = replaceBusy ? "Reemplazando..." : "Reemplazar documento";
    replaceClose.disabled = replaceBusy;
    replaceCancel.disabled = replaceBusy;
    replaceCancel.textContent = replaceAttempted ? "Cerrar y actualizar" : "Cancelar";
    replaceDialog.setAttribute("aria-busy", String(replaceBusy));
    setDocumentsBusy(Boolean(documentsRequest));
}

function openDocumentReplace(file) {
    if (currentView !== "documents" || !documentsFolderId || documentsRequest || documentsCreating ||
        documentsFolderDialog.open || uploadDialog.open || accessDialog.open || renameDialog.open || replaceDialog.open || moveDialog.open || trashDialog.open || visibilityDialog.open ||
        !documentsFiles.includes(file) || !documentReplaceAvailable(file)) return;
    replaceTarget = { id: file.id, name: file.name, mimeType: file.mimeType,
        modifiedTime: file.modifiedTime, folderId: documentsFolderId, extension: documentNameExtension(file.name) };
    replaceFile = null;
    replaceAttempted = false;
    replaceForm.reset();
    replaceOriginal.textContent = `${file.name} · ${formatDocumentSize(file.size)}`;
    replaceHint.textContent = `Misma extensión (${replaceTarget.extension || "sin extensión"}) · Máximo 4 MB`;
    if (replaceTarget.extension && /^\.[a-z0-9]+$/i.test(replaceTarget.extension)) {
        replaceInput.accept = replaceTarget.extension;
    } else {
        replaceInput.removeAttribute("accept");
    }
    setReplaceFeedback("");
    replaceDialog.showModal();
    renderReplaceState();
    replaceChoose.focus();
}

function chooseReplacement(files) {
    if (!replaceDialog.open || !replaceTarget || replaceBusy || replaceAttempted) return;
    replaceFile = null;
    const file = files[0];
    let problem = "";
    if (files.length !== 1 || !file) problem = "Selecciona un solo archivo.";
    else if (!file.name.trim() || file.name.length > 200 || /[\u0000-\u001f\u007f/\\]/u.test(file.name) || file.name === "." || file.name === "..") problem = "El nombre del archivo no es válido (máximo 200 caracteres).";
    else if (!file.size || file.size > uploadMaxBytes) problem = file.size ? "El archivo supera el límite de 4 MB." : "El archivo está vacío.";
    else if (documentNameExtension(file.name).toLowerCase() !== replaceTarget.extension.toLowerCase()) problem = "Selecciona un archivo con la misma extensión del original.";
    else if (file.type && file.type.toLowerCase() !== "application/octet-stream" && file.type.toLowerCase() !== replaceTarget.mimeType.toLowerCase()) problem = "Selecciona un archivo del mismo tipo que el original.";
    else replaceFile = file;
    setReplaceFeedback(problem, Boolean(problem));
    renderReplaceState();
}

async function closeDocumentReplace(result = null) {
    if (!replaceDialog.open || replaceBusy) return;
    const target = replaceTarget;
    const refresh = replaceAttempted;
    replaceDialog.close();
    replaceTarget = null;
    replaceFile = null;
    replaceAttempted = false;
    replaceForm.reset();
    replaceOriginal.textContent = "";
    replaceDrop.classList.remove("is-dragging");
    setReplaceFeedback("");
    renderReplaceState();
    if (refresh && target && currentView === "documents" && documentsFolderId === target.folderId) {
        await loadDocuments(target.folderId);
        if (currentView !== "documents" || (documentsFolderId && documentsFolderId !== target.folderId)) return;
        if (result) {
            documentsSuccess.textContent = result.changed ? `Contenido de «${target.name}» actualizado en Google Drive.` : `«${target.name}» ya tenía el mismo contenido. No se realizaron cambios.`;
            if (!documentsFolderId) documentsSuccess.textContent += " Actualiza el listado para consultarlo.";
            documentsSuccess.hidden = false;
        } else {
            documentsFeedback.textContent = [documentsFeedback.textContent, "Verifica el documento actual antes de volver a reemplazarlo."].filter(Boolean).join(" ");
            documentsFeedback.hidden = false;
        }
        const button = [...documentsTable.querySelectorAll("button")].find(b => b.getAttribute("aria-label") === `Reemplazar ${target.name}`);
        if (button && !button.disabled) button.focus();
        else if (!documentsRefresh.disabled) documentsRefresh.focus();
    }
}

replaceChoose.addEventListener("click", () => replaceInput.click());
replaceInput.addEventListener("change", () => {
    if (replaceInput.files.length) chooseReplacement(replaceInput.files);
    replaceInput.value = "";
});
replaceDrop.addEventListener("dragover", event => {
    event.preventDefault();
    if (!replaceBusy && !replaceAttempted) replaceDrop.classList.add("is-dragging");
});
replaceDrop.addEventListener("dragleave", () => replaceDrop.classList.remove("is-dragging"));
replaceDrop.addEventListener("drop", event => {
    event.preventDefault();
    replaceDrop.classList.remove("is-dragging");
    chooseReplacement(event.dataTransfer.files);
});
replaceDialog.addEventListener("dragover", event => event.preventDefault());
replaceDialog.addEventListener("drop", event => event.preventDefault());
replaceClose.addEventListener("click", () => closeDocumentReplace());
replaceCancel.addEventListener("click", () => closeDocumentReplace());
replaceDialog.addEventListener("cancel", event => {
    event.preventDefault();
    closeDocumentReplace();
});

replaceForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (!replaceDialog.open || replaceBusy || replaceAttempted || !replaceTarget || !replaceFile ||
        documentsRequest || currentView !== "documents" || replaceTarget.folderId !== documentsFolderId) return;
    const target = replaceTarget;
    const file = replaceFile;
    const form = new FormData();
    form.append("fileId", target.id);
    form.append("folderId", target.folderId);
    form.append("expectedName", target.name);
    form.append("expectedModifiedTime", target.modifiedTime);
    form.append("file", file, file.name);
    replaceAttempted = true;
    replaceBusy = true;
    renderReplaceState();
    setReplaceFeedback("Actualizando el contenido en Google Drive...");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 65000);
    let confirmed = null;
    try {
        const response = await fetch("/.netlify/functions/drive-replace", {
            method: "POST", credentials: "same-origin", cache: "no-store", signal: controller.signal,
            headers: { Accept: "application/json" }, body: form
        });
        if (response.status === 401) {
            window.location.replace("/portal/");
            return;
        }
        const result = await response.json().catch(() => null);
        if (!response.ok || result?.success !== true || typeof result.changed !== "boolean" ||
            result.file?.id !== target.id || result.file.name !== target.name || result.file.mimeType !== target.mimeType ||
            result.file.isFolder !== false || Number(result.file.size) !== file.size || !Number.isFinite(Date.parse(result.file.modifiedTime))) {
            throw new Error(typeof result?.error === "string" ? result.error : "No se pudo confirmar el reemplazo.");
        }
        confirmed = result;
    } catch (error) {
        setReplaceFeedback(`${error.name === "AbortError" ? "La solicitud tardó demasiado." : (error.message || "Error de conexión.")} Cierra y actualiza el listado antes de volver a intentar.`, true);
    } finally {
        clearTimeout(timeout);
        replaceBusy = false;
        renderReplaceState();
    }
    if (confirmed) await closeDocumentReplace(confirmed);
    else replaceCancel.focus();
});



/* -----------------------------------------
   MOVER ARCHIVOS Y CARPETAS
----------------------------------------- */
const moveDialog = document.getElementById("documents-move-dialog");
const moveForm = document.getElementById("documents-move-form");
const moveTitle = document.getElementById("documents-move-title");
const moveOriginal = document.getElementById("documents-move-original");
const movePath = document.getElementById("documents-move-path");
const moveList = document.getElementById("documents-move-list");
const moveBack = document.getElementById("documents-move-back");
const moveRoot = document.getElementById("documents-move-root");
const moveMore = document.getElementById("documents-move-more");
const moveRetry = document.getElementById("documents-move-retry");
const moveFeedback = document.getElementById("documents-move-feedback");
const moveSubmit = document.getElementById("documents-move-submit");
const moveCancel = document.getElementById("documents-move-cancel");
const moveClose = document.getElementById("documents-move-close");
const moveDestination = document.getElementById("documents-move-destination");
let moveTarget = null;
let moveBreadcrumbs = [];
let moveFolders = [];
let moveNextPage = null;
let moveRequest = null;
let moveBusy = false;
let moveAttempted = false;
let moveListValid = false;
let moveRetryId = null;

function moveValidId(id) { return typeof id === "string" && /^[a-zA-Z0-9_-]{1,256}$/.test(id); }

function documentMoveAvailable(file) {
    return moveValidId(file.id) && file.id !== documentsPath[0]?.id &&
        typeof file.name === "string" && file.name.length > 0 && file.name.length <= 4096 &&
        typeof file.mimeType === "string" && file.mimeType.length > 0 &&
        file.mimeType !== "application/vnd.google-apps.shortcut";
}

function setMoveFeedback(message, error = false) {
    moveFeedback.textContent = message;
    moveFeedback.classList.toggle("error", error);
    moveFeedback.hidden = !message;
}

function renderMoveState() {
    const locked = Boolean(moveRequest) || moveBusy || moveAttempted;
    const destination = moveBreadcrumbs.at(-1)?.id;
    const same = destination === moveTarget?.folderId;
    const circular = moveBreadcrumbs.some(folder => folder.id === moveTarget?.id);
    movePath.textContent = moveBreadcrumbs.map(folder => folder.name).join(" / ") || "MILLA_DOCUMENTOS";
    moveDestination.textContent = moveListValid && destination ? (same ? "Esta es la ubicación actual." : `Destino: ${movePath.textContent}`) : "Selecciona una carpeta de destino.";
    moveBack.disabled = locked || moveBreadcrumbs.length < 2;
    moveRoot.disabled = locked || (moveListValid && moveBreadcrumbs.length === 1);
    moveMore.hidden = !moveNextPage || !moveListValid;
    moveMore.disabled = locked;
    moveRetry.hidden = moveListValid || Boolean(moveRequest) || moveAttempted;
    moveRetry.disabled = locked;
    moveSubmit.disabled = locked || !moveTarget || !moveListValid || !destination || same || circular;
    moveSubmit.textContent = moveBusy ? "Moviendo..." : "Mover aquí";
    moveCancel.disabled = moveBusy;
    moveClose.disabled = moveBusy;
    moveCancel.textContent = moveAttempted ? "Cerrar y actualizar" : "Cancelar";
    moveDialog.setAttribute("aria-busy", String(Boolean(moveRequest) || moveBusy));
    moveList.replaceChildren();
    for (const folder of moveFolders) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "documents-move-folder";
        button.disabled = locked || folder.id === moveTarget?.id;
        if (folder.id === moveTarget?.id) button.title = "No puedes mover una carpeta dentro de sí misma.";
        const name = document.createElement("span");
        name.textContent = folder.name;
        const arrow = document.createElement("span");
        arrow.textContent = "›";
        arrow.setAttribute("aria-hidden", "true");
        button.append(documentIcon(true), name, arrow);
        button.addEventListener("click", () => loadMoveFolders(folder.id));
        moveList.append(button);
    }
    if (!moveFolders.length) {
        const message = document.createElement("p");
        message.textContent = moveRequest ? "Consultando carpetas..." : !moveListValid ? "Listado no disponible." : moveNextPage ? "No hay carpetas en esta página. Puedes cargar más." : "No hay subcarpetas.";
        moveList.append(message);
    }
    setDocumentsBusy(Boolean(documentsRequest));
}

async function loadMoveFolders(folderId, append = false) {
    if (!moveDialog.open || !moveTarget || moveRequest || moveBusy || moveAttempted) return;
    if (!moveValidId(folderId) || folderId === moveTarget.id || (append && (!moveNextPage || !moveListValid || folderId !== moveBreadcrumbs.at(-1)?.id))) return;
    const target = moveTarget;
    const controller = new AbortController();
    moveRequest = controller;
    const pageToken = append ? moveNextPage : null;
    moveRetryId = folderId;
    moveListValid = false;
    if (!append) { moveFolders = []; moveNextPage = null; }
    setMoveFeedback("Consultando carpetas de Google Drive...");
    renderMoveState();
    const timeout = setTimeout(() => controller.abort(), 65000);
    try {
        const response = await fetch("/.netlify/functions/drive-list", {
            method: "POST", credentials: "same-origin", cache: "no-store", signal: controller.signal,
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({ folderId, pageToken })
        });
        if (moveRequest !== controller) return;
        if (response.status === 401) { window.location.replace("/portal/"); return; }
        const result = await response.json().catch(() => null);
        if (moveRequest !== controller) return;
        if (!response.ok || result?.success !== true) throw new Error(typeof result?.error === "string" ? result.error : "No fue posible consultar las carpetas.");
        const crumbs = result.breadcrumbs;
        if (result.folder?.id !== folderId || !Array.isArray(crumbs) || !crumbs.length ||
            crumbs[0]?.id !== target.rootId || crumbs.at(-1)?.id !== folderId ||
            crumbs.some(folder => !moveValidId(folder?.id) || typeof folder.name !== "string" || folder.id === target.id) ||
            new Set(crumbs.map(folder => folder.id)).size !== crumbs.length || !Array.isArray(result.files) ||
            (result.nextPageToken != null && (typeof result.nextPageToken !== "string" || !result.nextPageToken || result.nextPageToken.length > 8192 || result.nextPageToken === pageToken))) {
            throw new Error("No se pudo validar la ubicación de destino.");
        }
        const folders = new Map((append ? moveFolders : []).map(folder => [folder.id, folder]));
        for (const folder of result.files) {
            if (folder?.isFolder === true && folder.mimeType === "application/vnd.google-apps.folder" && moveValidId(folder.id) && typeof folder.name === "string" && !crumbs.some(crumb => crumb.id === folder.id)) folders.set(folder.id, folder);
        }
        moveBreadcrumbs = crumbs;
        moveFolders = [...folders.values()];
        moveNextPage = result.nextPageToken || null;
        moveListValid = true;
        setMoveFeedback("");
    } catch (error) {
        if (moveRequest !== controller) return;
        moveFolders = [];
        moveNextPage = null;
        setMoveFeedback(error.name === "AbortError" ? "La consulta tardó demasiado. Intenta nuevamente." : (error.message || "Error de conexión."), true);
    } finally {
        clearTimeout(timeout);
        if (moveRequest === controller) { moveRequest = null; renderMoveState(); }
    }
}

function openDocumentMove(file) {
    if (currentView !== "documents" || !documentsFolderId || documentsRequest || documentsCreating ||
        documentsFolderDialog.open || uploadDialog.open || accessDialog.open || renameDialog.open || replaceDialog.open || moveDialog.open || trashDialog.open || visibilityDialog.open ||
        !documentsFiles.includes(file) || !documentMoveAvailable(file) || !moveValidId(documentsPath[0]?.id)) return;
    moveTarget = { id: file.id, name: file.name, isFolder: file.isFolder, mimeType: file.mimeType, folderId: documentsFolderId, rootId: documentsPath[0].id };
    moveTitle.textContent = file.isFolder ? "Mover carpeta" : "Mover documento";
    moveOriginal.textContent = file.name;
    moveBreadcrumbs = []; moveFolders = []; moveNextPage = null; moveListValid = false;
    moveAttempted = false; moveRetryId = moveTarget.rootId;
    setMoveFeedback("");
    moveDialog.showModal();
    renderMoveState();
    moveCancel.focus();
    loadMoveFolders(moveTarget.rootId);
}

async function closeDocumentMove(result = null) {
    if (!moveDialog.open || moveBusy) return;
    const target = moveTarget;
    const refresh = moveAttempted;
    const destinationName = moveBreadcrumbs.map(folder => folder.name).join(" / ");
    const request = moveRequest;
    moveRequest = null;
    request?.abort();
    moveDialog.close();
    moveTarget = null; moveBreadcrumbs = []; moveFolders = []; moveNextPage = null;
    moveListValid = false; moveAttempted = false; moveRetryId = null;
    setMoveFeedback("");
    renderMoveState();
    if (refresh && target && currentView === "documents" && documentsFolderId === target.folderId) {
        await loadDocuments(target.folderId);
        if (currentView !== "documents" || (documentsFolderId && documentsFolderId !== target.folderId)) return;
        if (result) {
            documentsSuccess.textContent = result.changed ? `«${target.name}» se movió a ${destinationName}.` : "El documento ya estaba en la ubicación seleccionada.";
            if (!documentsFolderId) documentsSuccess.textContent += " Actualiza el listado para consultarlo.";
            documentsSuccess.hidden = false;
        } else {
            documentsFeedback.textContent = [documentsFeedback.textContent, "Verifica la ubicación actual del documento antes de volver a moverlo."].filter(Boolean).join(" ");
            documentsFeedback.hidden = false;
        }
    }
    if (target && currentView === "documents") {
        const button = [...documentsTable.querySelectorAll("button")].find(b => b.getAttribute("aria-label") === `Mover ${target.name}`);
        if (button && !button.disabled) button.focus();
        else if (!documentsRefresh.disabled) documentsRefresh.focus();
    }
}

moveBack.addEventListener("click", () => loadMoveFolders(moveBreadcrumbs.at(-2)?.id));
moveRoot.addEventListener("click", () => loadMoveFolders(moveTarget?.rootId));
moveMore.addEventListener("click", () => loadMoveFolders(moveBreadcrumbs.at(-1)?.id, true));
moveRetry.addEventListener("click", () => loadMoveFolders(moveRetryId));
moveClose.addEventListener("click", () => closeDocumentMove());
moveCancel.addEventListener("click", () => closeDocumentMove());
moveDialog.addEventListener("cancel", event => { event.preventDefault(); closeDocumentMove(); });
moveForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (!moveDialog.open || !moveTarget || moveRequest || moveBusy || moveAttempted || !moveListValid ||
        documentsRequest || currentView !== "documents" || moveTarget.folderId !== documentsFolderId) return;
    const target = moveTarget;
    const destinationFolderId = moveBreadcrumbs.at(-1)?.id;
    if (!moveValidId(destinationFolderId) || destinationFolderId === target.folderId || moveBreadcrumbs.some(folder => folder.id === target.id)) return;
    moveAttempted = true; moveBusy = true;
    setMoveFeedback("Moviendo elemento en Google Drive...");
    renderMoveState();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 65000);
    let confirmed = null;
    try {
        const response = await fetch("/.netlify/functions/drive-move", {
            method: "POST", credentials: "same-origin", cache: "no-store", signal: controller.signal,
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({ fileId: target.id, destinationFolderId, expectedParentId: target.folderId, expectedName: target.name })
        });
        if (response.status === 401) { window.location.replace("/portal/"); return; }
        const result = await response.json().catch(() => null);
        if (!response.ok || result?.success !== true || typeof result.changed !== "boolean" ||
            result.destinationFolderId !== destinationFolderId || result.file?.id !== target.id ||
            result.file.name !== target.name || result.file.mimeType !== target.mimeType ||
            result.file.isFolder !== target.isFolder || result.file.parentFolderId !== destinationFolderId) {
            throw new Error(typeof result?.error === "string" ? result.error : "No se pudo confirmar el movimiento.");
        }
        confirmed = result;
    } catch (error) {
        setMoveFeedback(`${error.name === "AbortError" ? "La solicitud tardó demasiado." : (error.message || "Error de conexión.")} Cierra y actualiza el listado antes de volver a intentar.`, true);
    } finally {
        clearTimeout(timeout);
        moveBusy = false;
        renderMoveState();
    }
    if (confirmed) await closeDocumentMove(confirmed);
    else moveCancel.focus();
});

/* -----------------------------------------
   ENVIAR DOCUMENTOS A LA PAPELERA
----------------------------------------- */
const trashDialog = document.getElementById("documents-trash-dialog");
const trashTitle = document.getElementById("documents-trash-title");
const trashOriginal = document.getElementById("documents-trash-original");
const trashDescription = document.getElementById("documents-trash-description");
const trashForm = document.getElementById("documents-trash-form");
const trashFeedback = document.getElementById("documents-trash-feedback");
const trashSubmit = document.getElementById("documents-trash-submit");
const trashCancel = document.getElementById("documents-trash-cancel");
const trashClose = document.getElementById("documents-trash-close");
let trashTarget = null;
let trashBusy = false;
let trashAttempted = false;

function documentTrashAvailable(file) {
    return documentMoveAvailable(file) &&
        typeof file.modifiedTime === "string" && file.modifiedTime.length <= 64 &&
        Number.isFinite(Date.parse(file.modifiedTime));
}

function setTrashFeedback(message, error = false) {
    trashFeedback.textContent = message;
    trashFeedback.classList.toggle("error", error);
    trashFeedback.hidden = !message;
}

function renderTrashState() {
    trashSubmit.disabled = trashBusy || trashAttempted || !trashTarget;
    trashSubmit.textContent = trashBusy ? "Enviando..." : "Enviar a papelera";
    trashCancel.disabled = trashBusy;
    trashClose.disabled = trashBusy;
    trashCancel.textContent = trashAttempted && !trashBusy ? "Cerrar y actualizar" : "Cancelar";
    trashDialog.setAttribute("aria-busy", String(trashBusy));
    setDocumentsBusy(Boolean(documentsRequest));
}

function openDocumentTrash(file) {
    if (currentView !== "documents" || !moveValidId(documentsFolderId) || documentsRequest || documentsCreating ||
        documentsFolderDialog.open || uploadDialog.open || accessDialog.open || renameDialog.open || replaceDialog.open || moveDialog.open || trashDialog.open || visibilityDialog.open ||
        !documentsFiles.includes(file) || !documentTrashAvailable(file)) return;
    trashTarget = { id: file.id, name: file.name, mimeType: file.mimeType, isFolder: file.isFolder,
        modifiedTime: file.modifiedTime, folderId: documentsFolderId };
    trashAttempted = false;
    trashTitle.textContent = file.isFolder ? "Eliminar carpeta" : "Eliminar documento";
    trashOriginal.textContent = file.name;
    trashDescription.textContent = file.isFolder
        ? "La carpeta y todo su contenido dejarán de estar disponibles en MILLA. Se enviarán a la papelera de Google Drive."
        : "El documento dejará de estar disponible en MILLA. Se enviará a la papelera de Google Drive.";
    setTrashFeedback("");
    trashDialog.showModal();
    renderTrashState();
    trashCancel.focus();
}

async function closeDocumentTrash(confirmed = false) {
    if (!trashDialog.open || trashBusy) return;
    const target = trashTarget;
    const refresh = trashAttempted;
    trashDialog.close();
    trashTarget = null;
    trashAttempted = false;
    trashOriginal.textContent = "";
    setTrashFeedback("");
    renderTrashState();
    if (refresh && target && currentView === "documents" && documentsFolderId === target.folderId) {
        await loadDocuments(target.folderId);
        if (currentView !== "documents" || (documentsFolderId && documentsFolderId !== target.folderId)) return;
        if (confirmed) {
            documentsSuccess.textContent = `«${target.name}» se envió a la papelera de Google Drive.${documentsFolderId ? "" : " Actualiza el listado para consultarlo."}`;
            documentsSuccess.hidden = false;
        } else {
            documentsFeedback.textContent = [documentsFeedback.textContent, "Verifica el listado antes de volver a intentar la eliminación."].filter(Boolean).join(" ");
            documentsFeedback.hidden = false;
        }
    }
    if (target && currentView === "documents") {
        const button = [...documentsTable.querySelectorAll("button")].find(b => b.getAttribute("aria-label") === `Eliminar ${target.name}`);
        if (button && !button.disabled) button.focus();
        else if (!documentsRefresh.disabled) documentsRefresh.focus();
    }
}

trashClose.addEventListener("click", () => closeDocumentTrash());
trashCancel.addEventListener("click", () => closeDocumentTrash());
trashDialog.addEventListener("cancel", event => { event.preventDefault(); closeDocumentTrash(); });
trashForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (!trashDialog.open || !trashTarget || trashBusy || trashAttempted || documentsRequest || documentsCreating ||
        currentView !== "documents" || trashTarget.folderId !== documentsFolderId) return;
    const target = trashTarget;
    trashAttempted = true;
    trashBusy = true;
    setTrashFeedback("Enviando a la papelera de Google Drive...");
    renderTrashState();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 65000);
    let confirmed = false;
    try {
        const response = await fetch("/.netlify/functions/drive-trash", {
            method: "POST", credentials: "same-origin", cache: "no-store", signal: controller.signal,
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({ fileId: target.id, expectedParentId: target.folderId, expectedName: target.name,
                expectedModifiedTime: target.modifiedTime, confirmed: true })
        });
        if (response.status === 401) { window.location.replace("/portal/"); return; }
        const result = await response.json().catch(() => null);
        if (!response.ok || result?.success !== true || result.trashed !== true || result.file?.id !== target.id ||
            result.file.name !== target.name || result.file.mimeType !== target.mimeType || result.file.isFolder !== target.isFolder) {
            throw new Error(typeof result?.error === "string" ? result.error : "No se pudo confirmar el envío a la papelera.");
        }
        confirmed = true;
    } catch (error) {
        setTrashFeedback(`${error.name === "AbortError" ? "La solicitud tardó demasiado." : (error.message || "Error de conexión.")} Cierra y actualiza el listado antes de volver a intentar.`, true);
    } finally {
        clearTimeout(timeout);
        trashBusy = false;
        renderTrashState();
    }
    if (confirmed) await closeDocumentTrash(true);
    else trashCancel.focus();
});

/* -----------------------------------------
   DOCUMENTOS — VISIBILIDAD Y PUBLICACIÓN
----------------------------------------- */

const visibilityDialog = document.getElementById("documents-visibility-dialog");
const visibilityTitle = document.getElementById("documents-visibility-title");
const visibilityOriginal = document.getElementById("documents-visibility-original");
const visibilityDescription = document.getElementById("documents-visibility-description");
const visibilityNote = document.getElementById("documents-visibility-note");
const visibilityForm = document.getElementById("documents-visibility-form");
const visibilityFeedback = document.getElementById("documents-visibility-feedback");
const visibilitySubmit = document.getElementById("documents-visibility-submit");
const visibilityCancel = document.getElementById("documents-visibility-cancel");
const visibilityClose = document.getElementById("documents-visibility-close");
let visibilityTarget = null;
let visibilityBusy = false;
let visibilityAttempted = false;

function documentVisibilityAvailable(file) {
    return file?.isFolder === false && moveValidId(file.id) &&
        file.id !== documentsPath[0]?.id && typeof file.name === "string" &&
        typeof file.mimeType === "string" && !!file.mimeType &&
        !file.mimeType.startsWith("application/vnd.google-apps.") &&
        typeof file.published === "boolean" && file.canPublish === true &&
        typeof file.version === "string" && /^\d{1,30}$/.test(file.version);
}

function documentVisibilityControl(file) {
    const available = documentVisibilityAvailable(file);
    const control = document.createElement(available ? "button" : "span");
    control.className = "document-visibility-control";
    if (file.isFolder) {
        control.textContent = "—";
        control.title = "La publicación es individual por documento.";
        return control;
    }
    if (typeof file.published !== "boolean") {
        control.textContent = "Sin verificar";
        control.title = "Actualiza el listado para consultar la visibilidad.";
        return control;
    }
    const published = file.published === true;
    control.classList.toggle("is-published", published);
    const label = document.createElement("span");
    label.textContent = published ? "Publicado" : "Privado";
    if (available) {
        control.type = "button";
        control.dataset.visibilityId = file.id;
        control.title = published ? "Retirar publicación" : "Publicar para colaboradores";
        control.setAttribute("aria-label", `${control.title}: ${file.name} (${label.textContent})`);
        const indicator = document.createElement("span");
        indicator.className = "document-visibility-switch";
        indicator.setAttribute("aria-hidden", "true");
        control.appendChild(indicator);
        control.addEventListener("click", () => openDocumentVisibility(file));
    } else {
        control.title = "No se puede cambiar la visibilidad de este documento. Se requiere un archivo compatible, editable y descargable de hasta 4 MB.";
        control.classList.add("is-unavailable");
    }
    control.appendChild(label);
    return control;
}

function setVisibilityFeedback(message, error = false) {
    visibilityFeedback.textContent = message;
    visibilityFeedback.classList.toggle("error", error);
    visibilityFeedback.hidden = !message;
}

function renderVisibilityState() {
    visibilitySubmit.disabled = visibilityBusy || visibilityAttempted || !visibilityTarget;
    visibilitySubmit.textContent = visibilityBusy ? "Guardando..." : visibilityTarget?.published === false ? "Retirar publicación" : "Publicar documento";
    visibilityCancel.disabled = visibilityBusy;
    visibilityClose.disabled = visibilityBusy;
    visibilityCancel.textContent = visibilityAttempted && !visibilityBusy ? "Cerrar y actualizar" : "Cancelar";
    visibilityDialog.setAttribute("aria-busy", String(visibilityBusy));
    setDocumentsBusy(Boolean(documentsRequest));
}

function openDocumentVisibility(file) {
    if (currentView !== "documents" || !moveValidId(documentsFolderId) || documentsRequest || documentsCreating ||
        documentsFolderDialog.open || uploadDialog.open || accessDialog.open || renameDialog.open || replaceDialog.open || moveDialog.open || trashDialog.open || visibilityDialog.open ||
        !documentsFiles.includes(file) || !documentVisibilityAvailable(file)) return;
    const published = !file.published;
    visibilityTarget = { id: file.id, name: file.name, folderId: documentsFolderId, version: file.version, published };
    visibilityAttempted = false;
    visibilityTitle.textContent = published ? "Publicar documento" : "Retirar publicación";
    visibilityOriginal.textContent = file.name;
    visibilityDescription.textContent = published
        ? "¿Deseas autorizar esta versión del documento para los colaboradores de MILLA?"
        : "¿Deseas retirar la autorización de este documento para los colaboradores de MILLA?";
    visibilityNote.textContent = published
        ? "La autorización se aplica únicamente a esta versión. El archivo seguirá siendo privado en Google Drive. Los colaboradores podrán ver el nombre del archivo y de sus carpetas superiores; los demás archivos seguirán sujetos a su propia publicación."
        : "El documento permanecerá en Google Drive y seguirá disponible para los administradores. Las copias previamente descargadas no pueden revocarse.";
    setVisibilityFeedback("");
    visibilityDialog.showModal();
    renderVisibilityState();
    visibilityCancel.focus();
}

async function closeDocumentVisibility(saved = false) {
    if (!visibilityDialog.open || visibilityBusy) return;
    const target = visibilityTarget;
    const refresh = visibilityAttempted;
    visibilityDialog.close();
    visibilityTarget = null;
    visibilityAttempted = false;
    visibilityOriginal.textContent = "";
    setVisibilityFeedback("");
    renderVisibilityState();
    if (refresh && target && currentView === "documents" && documentsFolderId === target.folderId) {
        await loadDocuments(target.folderId);
        if (currentView !== "documents" || (documentsFolderId && documentsFolderId !== target.folderId)) return;
        if (saved) {
            documentsSuccess.textContent = `${target.published ? "Publicación registrada" : "Publicación retirada"}: «${target.name}».${documentsFolderId ? "" : " Actualiza el listado para consultar su estado."}`;
            documentsSuccess.hidden = false;
        } else {
            documentsFeedback.textContent = [documentsFeedback.textContent, "Verifica el estado actual antes de volver a cambiar la visibilidad."].filter(Boolean).join(" ");
            documentsFeedback.hidden = false;
        }
    }
    if (target && currentView === "documents") {
        const button = [...documentsTable.querySelectorAll("button")].find(b => b.dataset.visibilityId === target.id);
        if (button && !button.disabled) button.focus();
        else if (!documentsRefresh.disabled) documentsRefresh.focus();
    }
}

visibilityClose.addEventListener("click", () => closeDocumentVisibility());
visibilityCancel.addEventListener("click", () => closeDocumentVisibility());
visibilityDialog.addEventListener("cancel", event => { event.preventDefault(); closeDocumentVisibility(); });
visibilityForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (!visibilityDialog.open || !visibilityTarget || visibilityBusy || visibilityAttempted || documentsRequest || documentsCreating ||
        currentView !== "documents" || visibilityTarget.folderId !== documentsFolderId) return;
    const target = visibilityTarget;
    visibilityAttempted = true;
    visibilityBusy = true;
    setVisibilityFeedback("Actualizando visibilidad...");
    renderVisibilityState();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 65000);
    let saved = false;
    try {
        const response = await fetch("/.netlify/functions/drive-visibility", {
            method: "POST", credentials: "same-origin", cache: "no-store", signal: controller.signal,
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({ fileId: target.id, expectedParentId: target.folderId,
                expectedVersion: target.version, published: target.published, confirmed: true })
        });
        if (response.status === 401) { window.location.replace("/portal/"); return; }
        const result = await response.json().catch(() => null);
        if (!response.ok || result?.success !== true || result.file?.id !== target.id ||
            result.file.name !== target.name || result.file.published !== target.published ||
            typeof result.file.version !== "string" || !/^\d{1,30}$/.test(result.file.version)) {
            throw new Error(typeof result?.error === "string" ? result.error : "No se pudo confirmar el cambio de visibilidad.");
        }
        saved = true;
    } catch (error) {
        setVisibilityFeedback(`${error.name === "AbortError" ? "La solicitud tardó demasiado." : (error.message || "Error de conexión.")} Cierra y actualiza el listado antes de volver a intentar.`, true);
    } finally {
        clearTimeout(timeout);
        visibilityBusy = false;
        renderVisibilityState();
    }
    if (saved) await closeDocumentVisibility(true);
    else visibilityCancel.focus();
});

/* -----------------------------------------
   INICIALIZACIÓN
----------------------------------------- */

updateDate();
verifyAdminAccess();
