"use strict";

function recordActivity(activity, status) {
    const logEntry = {
        time: new Date().toISOString(),
        activity: activity,
        status: status
    };

    try {
        const storedLogs = localStorage.getItem("citizenLogs");
        const logs = storedLogs ? JSON.parse(storedLogs) : [];
        if (!Array.isArray(logs)) {
            throw new Error("Stored citizen activity log is not a list.");
        }
        logs.push(logEntry);
        localStorage.setItem("citizenLogs", JSON.stringify(logs));
        console.info("Activity recorded:", logEntry);
        return true;
    } catch (error) {
        console.error("Could not save citizen activity log:", error);
        return false;
    }
}

const menuToggle = document.querySelector(".menu-toggle");
const primaryLinks = document.getElementById("primaryLinks");

if (menuToggle && primaryLinks) {
    menuToggle.addEventListener("click", function () {
        const isExpanded = menuToggle.getAttribute("aria-expanded") === "true";
        menuToggle.setAttribute("aria-expanded", String(!isExpanded));
        primaryLinks.classList.toggle("is-open", !isExpanded);
    });

    primaryLinks.addEventListener("click", function (event) {
        if (event.target.closest("a")) {
            menuToggle.setAttribute("aria-expanded", "false");
            primaryLinks.classList.remove("is-open");
        }
    });

    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && primaryLinks.classList.contains("is-open")) {
            menuToggle.setAttribute("aria-expanded", "false");
            primaryLinks.classList.remove("is-open");
            menuToggle.focus();
        }
    });
}

document.querySelectorAll("[data-password-toggle]").forEach(function (toggle) {
    toggle.addEventListener("click", function () {
        const input = document.getElementById(toggle.dataset.passwordToggle);
        if (!input) {
            console.error("Password visibility control has no matching input.");
            return;
        }

        const showPassword = input.type === "password";
        input.type = showPassword ? "text" : "password";
        toggle.textContent = showPassword ? "Hide" : "Show";
        toggle.setAttribute("aria-label", showPassword ? "Hide password" : "Show password");
        toggle.setAttribute("aria-pressed", String(showPassword));
    });
});

const serviceSearch = document.getElementById("serviceSearch");
const serviceQuery = document.getElementById("serviceQuery");
const serviceCards = Array.from(document.querySelectorAll(".service-card"));
const noResults = document.getElementById("noResults");
const searchResults = document.getElementById("searchResults");

function filterServices(query) {
    const term = query.trim().toLocaleLowerCase();
    let visibleCount = 0;

    serviceCards.forEach(function (card) {
        const searchableText = (card.textContent + " " + card.dataset.service).toLocaleLowerCase();
        const matches = !term || searchableText.includes(term);
        card.hidden = !matches;
        if (matches) visibleCount += 1;
    });

    noResults.hidden = visibleCount > 0;
    searchResults.textContent = term
        ? visibleCount + (visibleCount === 1 ? " service found." : " services found.")
        : "";
}

if (serviceSearch && serviceQuery) {
    serviceSearch.addEventListener("submit", function (event) {
        event.preventDefault();
        filterServices(serviceQuery.value);
        document.getElementById("services").scrollIntoView({ behavior: "smooth" });
    });

    serviceQuery.addEventListener("input", function () {
        filterServices(serviceQuery.value);
    });
}

const registrationForm = document.getElementById("registrationForm");
const registrationMessage = document.getElementById("registrationMessage");

if (registrationForm && registrationMessage) {
    registrationForm.addEventListener("submit", function (event) {
        event.preventDefault();
        const submitButton = registrationForm.querySelector("button[type=\"submit\"]");
        submitButton.disabled = true;

        const formData = new FormData(registrationForm);
        const payload = {
            fullname: formData.get("fullname"),
            email: formData.get("email"),
            phone: formData.get("phone"),
            password: formData.get("password")
        };

        fetch("/api/register", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
        })
            .then(async function (response) {
                const result = await response.json();
                if (!response.ok) throw new Error(result.error || "Registration failed.");
                registrationMessage.className = "form-message success";
                registrationMessage.textContent = result.message;
                registrationForm.reset();
                recordActivity("Registration completed", "CONNECTED");
            })
            .catch(function (error) {
                registrationMessage.className = "form-message error";
                registrationMessage.textContent = error.message;
                recordActivity("Registration failed", "ERROR");
            })
            .finally(function () {
                submitButton.disabled = false;
            });
    });
}

const loginForm = document.getElementById("loginForm");
const loginMessage = document.getElementById("loginMessage");
const loginSubmitButton = loginForm ? loginForm.querySelector("button[type=\"submit\"]") : null;
const adminLoginCard = document.getElementById("adminLogin");
const adminLoginForm = document.getElementById("adminLoginForm");
const adminLoginMessage = document.getElementById("adminLoginMessage");
const adminLoginSubmitButton = adminLoginForm ? adminLoginForm.querySelector("button[type=\"submit\"]") : null;
const showAdminLoginButton = document.getElementById("showAdminLogin");
const showCitizenLoginButton = document.getElementById("showCitizenLogin");
const dashboardMessage = document.getElementById("dashboardMessage");
const dashboardName = document.getElementById("dashboardName");
const dashboardTitle = document.getElementById("dashboardTitle");
const dashboardRoleTag = document.getElementById("dashboardRoleTag");
const citizenWorkspace = document.getElementById("dashboard");
const socDashboard = document.getElementById("socDashboard");
const adminApplications = document.getElementById("adminApplications");
const workspaceGrid = document.getElementById("workspaceGrid");
const dashboardApplicationCount = document.getElementById("dashboardApplicationCount");
const citizenApplicationsMessage = document.getElementById("citizenApplicationsMessage");
const citizenApplicationsList = document.getElementById("citizenApplicationsList");
const adminApplicationsMessage = document.getElementById("adminApplicationsMessage");
const adminApplicationList = document.getElementById("adminApplicationList");
const applicationForm = document.getElementById("applicationForm");
const applicationService = document.getElementById("applicationService");
const serviceSpecificFields = document.getElementById("serviceSpecificFields");
const applicationMessage = document.getElementById("applicationMessage");
const applicationAuthPrompt = document.getElementById("applicationAuthPrompt");
const applicationAuthMessage = document.getElementById("applicationAuthMessage");
const applicationLoginLink = document.getElementById("applicationLoginLink");
const logoutButton = document.getElementById("logoutButton");
const dashboardLoginLink = document.querySelector("#dashboard .text-link[href=\"#login\"]");
const headerLoginLink = document.getElementById("headerLoginLink");
const headerRegisterLink = document.getElementById("headerRegisterLink");
const profileControl = document.getElementById("profileControl");
const profileMenuToggle = document.getElementById("profileMenuToggle");
const profileMenu = document.getElementById("profileMenu");
const profileMenuName = document.getElementById("profileMenuName");
const profileMenuEmail = document.getElementById("profileMenuEmail");
const profileAvatar = document.getElementById("profileAvatar");
const profileMenuAvatar = document.getElementById("profileMenuAvatar");
const profileDashboardLink = document.getElementById("profileDashboardLink");
const profileDashboardLabel = document.getElementById("profileDashboardLabel");
const profileLogoutButton = document.getElementById("profileLogoutButton");
const applicationCatalog = window.JanSetuServiceCatalog;
let signedInRole = null;

function populateApplicationServices() {
    if (!Array.isArray(applicationCatalog) || applicationCatalog.length === 0) {
        applicationMessage.className = "form-message error";
        applicationMessage.textContent = "The service form could not load. Refresh the page or contact support.";
        applicationForm.querySelector("button[type=\"submit\"]").disabled = true;
        console.error("The service catalog is missing or invalid.");
        return;
    }

    applicationCatalog.forEach(function (service) {
        const option = document.createElement("option");
        option.value = service.id;
        option.textContent = service.label;
        applicationService.appendChild(option);
    });
}

function renderServiceFields(serviceId) {
    serviceSpecificFields.replaceChildren();
    const service = applicationCatalog.find(function (item) { return item.id === serviceId; });
    if (!service) return;

    service.fields.forEach(function (field) {
        const wrapper = document.createElement("div");
        wrapper.className = "service-field" + (field.type === "textarea" ? " service-field-wide" : "");
        const id = "applicationField-" + field.name;
        const label = document.createElement("label");
        label.htmlFor = id;
        label.textContent = field.label;

        let control;
        if (field.type === "select") {
            control = document.createElement("select");
            const placeholder = document.createElement("option");
            placeholder.value = "";
            placeholder.textContent = "Choose an option";
            placeholder.disabled = true;
            placeholder.selected = true;
            control.appendChild(placeholder);
            field.options.forEach(function (value) {
                const option = document.createElement("option");
                option.value = value;
                option.textContent = value;
                control.appendChild(option);
            });
        } else if (field.type === "textarea") {
            control = document.createElement("textarea");
            control.rows = 3;
            control.maxLength = field.maxLength;
            control.placeholder = "Enter " + field.label.toLowerCase();
        } else {
            control = document.createElement("input");
            control.type = field.type;
            if (field.type === "text") {
                control.maxLength = field.maxLength;
                control.placeholder = "Enter " + field.label.toLowerCase();
            } else if (field.type === "number") {
                control.min = String(field.min);
                control.max = String(field.max);
                control.step = "1";
            } else if (field.type === "date" && field.notFuture) {
                control.max = new Date().toISOString().slice(0, 10);
            }
        }

        control.id = id;
        control.name = field.name;
        control.required = true;
        wrapper.append(label, control);
        serviceSpecificFields.appendChild(wrapper);
    });
}

populateApplicationServices();
applicationService.addEventListener("change", function () {
    renderServiceFields(applicationService.value);
});

function closeProfileMenu() {
    profileMenu.hidden = true;
    profileMenuToggle.setAttribute("aria-expanded", "false");
}

function selectLoginForm(role) {
    const showAdminForm = role === "admin";
    loginForm.closest(".form-card").hidden = showAdminForm;
    adminLoginCard.hidden = !showAdminForm;
    if (showAdminForm) {
        loginForm.reset();
        loginMessage.textContent = "";
        adminLoginForm.elements.email.focus();
    } else {
        adminLoginForm.reset();
        adminLoginMessage.textContent = "";
    }
}

if (showAdminLoginButton) {
    showAdminLoginButton.addEventListener("click", function () {
        selectLoginForm("admin");
    });
}

if (showCitizenLoginButton) {
    showCitizenLoginButton.addEventListener("click", function () {
        selectLoginForm("citizen");
    });
}

if (applicationLoginLink) {
    applicationLoginLink.addEventListener("click", function (event) {
        event.preventDefault();
        selectLoginForm("citizen");
        window.location.hash = "#login";
        document.getElementById("login").scrollIntoView({ behavior: "smooth" });
        loginForm.elements.email.focus({ preventScroll: true });
    });
}

if (profileMenuToggle && profileMenu && profileControl) {
    profileMenuToggle.addEventListener("click", function () {
        const isOpen = profileMenuToggle.getAttribute("aria-expanded") === "true";
        profileMenu.hidden = isOpen;
        profileMenuToggle.setAttribute("aria-expanded", String(!isOpen));
    });

    profileDashboardLink.addEventListener("click", function (event) {
        event.preventDefault();
        closeProfileMenu();
        goToAccountDashboard();
    });

    document.addEventListener("click", function (event) {
        if (!profileControl.contains(event.target)) closeProfileMenu();
    });

    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && profileMenuToggle.getAttribute("aria-expanded") === "true") {
            closeProfileMenu();
            profileMenuToggle.focus();
        }
    });
}

function setApplicationAccess(role) {
    const isCitizen = role === "citizen";
    applicationAuthPrompt.hidden = isCitizen;
    applicationForm.hidden = !isCitizen;
    applicationAuthMessage.textContent = role === "admin"
        ? "Sign in with a citizen account to submit an application."
        : "Please sign in as a citizen to apply for a service.";
}

function createStatusBadge(status) {
    const badge = document.createElement("span");
    badge.className = "application-status status-" + status.toLowerCase().replace(/\s+/g, "-");
    badge.textContent = status;
    return badge;
}

function formatApplicationDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "Date unavailable" : date.toLocaleDateString();
}

async function loadCitizenApplications() {
    citizenApplicationsMessage.textContent = "Loading your applications…";
    citizenApplicationsList.replaceChildren();

    try {
        const response = await fetch("/api/applications", { credentials: "same-origin" });
        const result = await readApiResponse(response, "Could not load your applications.");
        const items = result.applications;
        dashboardApplicationCount.textContent = String(items.length);

        if (items.length === 0) {
            citizenApplicationsMessage.textContent = "You have not submitted any applications yet.";
            return;
        }

        citizenApplicationsMessage.textContent = "Select an application reference to check its status.";
        items.forEach(function (item) {
            const row = document.createElement("div");
            row.className = "application-row";
            const summary = document.createElement("div");
            const reference = document.createElement("button");
            reference.className = "application-reference";
            reference.type = "button";
            reference.textContent = item.reference;
            reference.addEventListener("click", function () {
                trackingForm.elements.reference.value = item.reference;
                document.getElementById("track").scrollIntoView({ behavior: "smooth" });
                trackingForm.requestSubmit();
            });
            const service = document.createElement("strong");
            service.textContent = item.service;
            const date = document.createElement("small");
            date.textContent = "Submitted " + formatApplicationDate(item.createdAt);
            summary.append(reference, service, date);
            row.append(summary, createStatusBadge(item.status));
            citizenApplicationsList.appendChild(row);
        });
    } catch (error) {
        dashboardApplicationCount.textContent = "Unavailable";
        citizenApplicationsMessage.textContent = error.message;
        console.error("Could not load citizen applications:", error);
    }
}

async function loadAdminApplications() {
    adminApplicationsMessage.className = "form-message";
    adminApplicationsMessage.textContent = "Loading applications…";
    adminApplicationList.replaceChildren();

    try {
        const response = await fetch("/api/admin/applications", { credentials: "same-origin" });
        const result = await readApiResponse(response, "Could not load the application list.");
        const items = result.applications;

        if (items.length === 0) {
            adminApplicationsMessage.textContent = "No citizen applications have been submitted yet.";
            return;
        }

        adminApplicationsMessage.textContent = items.length + (items.length === 1 ? " application." : " applications.");
        items.forEach(function (item) {
            const row = document.createElement("article");
            row.className = "admin-application";
            const heading = document.createElement("div");
            heading.className = "admin-application-heading";
            const identity = document.createElement("div");
            const reference = document.createElement("strong");
            reference.textContent = item.reference;
            const service = document.createElement("span");
            service.textContent = item.service;
            identity.append(reference, service);
            heading.append(identity, createStatusBadge(item.status));

            const citizen = document.createElement("p");
            citizen.className = "admin-application-citizen";
            citizen.textContent = item.fullname + " · " + item.email + (item.phone ? " · " + item.phone : "");
            const details = document.createElement("dl");
            details.className = "admin-application-details";
            const serviceSchema = applicationCatalog.find(function (serviceItem) {
                return serviceItem.id === item.serviceId;
            });
            const serviceDetails = item.serviceDetails && typeof item.serviceDetails === "object"
                ? item.serviceDetails
                : {};
            if (serviceSchema && Object.keys(serviceDetails).length > 0) {
                serviceSchema.fields.forEach(function (field) {
                    if (serviceDetails[field.name] === undefined) return;
                    const label = document.createElement("dt");
                    label.textContent = field.label;
                    const value = document.createElement("dd");
                    value.textContent = String(serviceDetails[field.name]);
                    details.append(label, value);
                });
            } else if (typeof item.details === "string" && item.details) {
                const legacyDetails = document.createElement("dd");
                legacyDetails.textContent = item.details;
                details.appendChild(legacyDetails);
            }
            const date = document.createElement("small");
            date.className = "admin-application-date";
            date.textContent = "Submitted " + formatApplicationDate(item.createdAt);

            const updateForm = document.createElement("form");
            updateForm.className = "admin-status-form";
            const label = document.createElement("label");
            label.textContent = "Update status";
            const select = document.createElement("select");
            select.setAttribute("aria-label", "Status for " + item.reference);
            ["Received", "Under Review", "Approved", "Rejected"].forEach(function (status) {
                const option = document.createElement("option");
                option.value = status;
                option.textContent = status;
                option.selected = status === item.status;
                select.appendChild(option);
            });
            const save = document.createElement("button");
            save.className = "button button-outline button-small";
            save.type = "submit";
            save.textContent = "Save status";
            updateForm.append(label, select, save);
            updateForm.addEventListener("submit", async function (event) {
                event.preventDefault();
                save.disabled = true;
                adminApplicationsMessage.className = "form-message";
                adminApplicationsMessage.textContent = "";
                try {
                    const updateResponse = await fetch("/api/admin/applications/" + encodeURIComponent(item.id) + "/status", {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json" },
                        credentials: "same-origin",
                        body: JSON.stringify({ status: select.value })
                    });
                    await readApiResponse(updateResponse, "Could not update the application status.");
                    await loadAdminApplications();
                } catch (error) {
                    adminApplicationsMessage.className = "form-message error";
                    adminApplicationsMessage.textContent = error.message;
                } finally {
                    save.disabled = false;
                }
            });

            row.append(heading, citizen, details, date, updateForm);
            adminApplicationList.appendChild(row);
        });
    } catch (error) {
        adminApplicationsMessage.className = "form-message error";
        adminApplicationsMessage.textContent = error.message;
        console.error("Could not load admin applications:", error);
    }
}

function showSignedInCitizen(citizen) {
    showSignedInAccount("citizen", citizen);
}

function showSignedInAdmin(admin) {
    showSignedInAccount("admin", { fullname: "Admin Officer", email: admin.email });
}

function showSignedInAccount(role, account) {
    const isAdmin = role === "admin";
    const fullname = account.fullname;
    const initials = fullname.trim().split(/\s+/).slice(0, 2).map(function (part) {
        return part.charAt(0);
    }).join("").toUpperCase() || "C";

    signedInRole = role;
    citizenWorkspace.hidden = isAdmin;
    socDashboard.hidden = !isAdmin;
    adminApplications.hidden = !isAdmin;
    workspaceGrid.classList.toggle("is-admin", isAdmin);
    dashboardTitle.textContent = isAdmin ? "Admin Officer SOC dashboard" : "Your citizen dashboard";
    dashboardRoleTag.textContent = isAdmin ? "ADMIN OFFICER WORKSPACE" : "CITIZEN WORKSPACE";
    dashboardName.textContent = fullname;
    dashboardMessage.textContent = isAdmin
        ? "Signed in as " + account.email + ". The SOC metrics shown are sample data, not live alerts."
        : "Signed in as " + account.email + ". You can apply for services and check your application status here.";
    logoutButton.hidden = false;
    dashboardLoginLink.hidden = true;
    headerLoginLink.hidden = true;
    headerRegisterLink.hidden = true;
    profileControl.hidden = false;
    profileMenuName.textContent = fullname;
    profileMenuEmail.textContent = account.email;
    profileAvatar.textContent = initials;
    profileMenuAvatar.textContent = initials;
    profileDashboardLink.href = isAdmin ? "#socDashboard" : "#dashboard";
    profileDashboardLabel.textContent = isAdmin ? "Admin dashboard" : "My dashboard";
    setApplicationAccess(role);
    if (isAdmin) {
        loadAdminApplications();
    } else {
        dashboardApplicationCount.textContent = "Loading";
        loadCitizenApplications();
    }
    closeProfileMenu();
}

function showSignedOutCitizen() {
    signedInRole = null;
    citizenWorkspace.hidden = false;
    socDashboard.hidden = true;
    adminApplications.hidden = true;
    workspaceGrid.classList.remove("is-admin");
    dashboardTitle.textContent = "Your citizen dashboard";
    dashboardRoleTag.textContent = "CITIZEN WORKSPACE";
    dashboardName.textContent = "Signed out";
    dashboardMessage.textContent = "Sign in to apply for services and view your application status.";
    logoutButton.hidden = true;
    dashboardLoginLink.hidden = false;
    headerLoginLink.hidden = false;
    headerRegisterLink.hidden = false;
    profileControl.hidden = true;
    profileDashboardLink.href = "#dashboard";
    profileDashboardLabel.textContent = "My dashboard";
    dashboardApplicationCount.textContent = "Sign in to view";
    citizenApplicationsMessage.textContent = "Sign in to view your applications.";
    citizenApplicationsList.replaceChildren();
    adminApplicationsMessage.textContent = "Sign in as an Admin Officer to view applications.";
    adminApplicationList.replaceChildren();
    setApplicationAccess(null);
    selectLoginForm("citizen");
    closeProfileMenu();
}

function goToAccountDashboard() {
    const isAdmin = signedInRole === "admin";
    const dashboard = document.getElementById(isAdmin ? "socDashboard" : "dashboard");
    window.history.replaceState(null, "", isAdmin ? "#socDashboard" : "#dashboard");
    dashboard.scrollIntoView({ behavior: "instant", block: "start" });
}

async function readApiResponse(response, fallbackMessage) {
    let result;
    try {
        result = await response.json();
    } catch (error) {
        throw new Error("The server returned an invalid response.");
    }

    if (!response.ok) {
        throw new Error(result.error || fallbackMessage);
    }
    return result;
}

async function submitLogin(form, message, submitButton, endpoint, role) {
    submitButton.disabled = true;
    message.className = "form-message";
    message.textContent = "";

    try {
        const response = await fetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify({
                email: form.elements.email.value,
                password: form.elements.password.value
            })
        });
        const result = await readApiResponse(response, "Sign-in failed.");

        if (role === "admin") {
            showSignedInAdmin(result.admin);
        } else {
            showSignedInCitizen(result.citizen);
        }
        message.className = "form-message success";
        message.textContent = result.message;
        form.reset();
        recordActivity(role === "admin" ? "Admin login attempt" : "Login attempt", "SUCCESS");
        goToAccountDashboard();
    } catch (error) {
        message.className = "form-message error";
        message.textContent = error.message;
        recordActivity(role === "admin" ? "Admin login attempt" : "Login attempt", "FAILED");
    } finally {
        submitButton.disabled = false;
    }
}

if (loginForm && loginMessage && loginSubmitButton) {
    loginForm.addEventListener("submit", function (event) {
        event.preventDefault();
        submitLogin(loginForm, loginMessage, loginSubmitButton, "/api/login", "citizen");
    });
    loginSubmitButton.disabled = false;
}

if (adminLoginForm && adminLoginMessage && adminLoginSubmitButton) {
    adminLoginForm.addEventListener("submit", function (event) {
        event.preventDefault();
        submitLogin(adminLoginForm, adminLoginMessage, adminLoginSubmitButton, "/api/admin/login", "admin");
    });
    adminLoginSubmitButton.disabled = false;
}

if (applicationForm && applicationMessage) {
    applicationForm.addEventListener("submit", async function (event) {
        event.preventDefault();
        const submitButton = applicationForm.querySelector("button[type=\"submit\"]");
        submitButton.disabled = true;
        applicationMessage.className = "form-message";
        applicationMessage.textContent = "";

        try {
            const response = await fetch("/api/applications", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "same-origin",
                body: JSON.stringify({
                    serviceId: applicationService.value,
                    details: Array.from(serviceSpecificFields.querySelectorAll("input, select, textarea"))
                        .reduce(function (values, field) {
                            values[field.name] = field.value;
                            return values;
                        }, {})
                })
            });
            const result = await readApiResponse(response, "Could not submit the application.");
            applicationMessage.className = "form-message success";
            applicationMessage.textContent = result.message + " Your reference number is " + result.application.reference + ".";
            serviceSpecificFields.querySelectorAll("input, select, textarea").forEach(function (field) {
                field.value = "";
            });
            trackingForm.elements.reference.value = result.application.reference;
            recordActivity("Service application submitted", "SUCCESS");
            await loadCitizenApplications();
        } catch (error) {
            applicationMessage.className = "form-message error";
            applicationMessage.textContent = error.message;
            recordActivity("Service application submitted", "FAILED");
        } finally {
            submitButton.disabled = false;
        }
    });
}

serviceCards.forEach(function (card) {
    const option = Array.from(applicationService.options).find(function (candidate) {
        return candidate.value === card.dataset.service;
    });
    if (!option) return;

    card.addEventListener("click", function (event) {
        event.preventDefault();
        applicationService.value = option.value;
        renderServiceFields(option.value);
        applicationMessage.textContent = "";
        document.getElementById("apply").scrollIntoView({ behavior: "smooth" });
        if (signedInRole === "citizen") {
            serviceSpecificFields.querySelector("input, select, textarea").focus({ preventScroll: true });
        } else {
            applicationLoginLink.focus({ preventScroll: true });
        }
    });
});

if (dashboardMessage && dashboardName && logoutButton) {
    fetch("/api/me", { credentials: "same-origin" })
        .then(async function (response) {
            if (response.status === 401) return null;
            const result = await readApiResponse(response, "Could not check the sign-in session.");
            return result;
        })
        .then(function (account) {
            if (account && account.role === "admin") {
                showSignedInAdmin(account.admin);
                goToAccountDashboard();
            } else if (account && account.role === "citizen") {
                showSignedInCitizen(account.citizen);
                goToAccountDashboard();
            } else {
                showSignedOutCitizen();
            }
        })
        .catch(function (error) {
            dashboardMessage.textContent = error.message;
            console.error("Could not load the citizen session:", error);
        });
}

async function logoutCitizen() {
    const logoutButtons = [logoutButton, profileLogoutButton].filter(Boolean);
    logoutButtons.forEach(function (button) { button.disabled = true; });

    try {
        const response = await fetch("/api/logout", {
            method: "POST",
            credentials: "same-origin"
        });
        const result = await readApiResponse(response, "Sign-out failed.");

        showSignedOutCitizen();
        loginMessage.className = "form-message success";
        loginMessage.textContent = result.message;
        recordActivity("Logout", "SUCCESS");
    } catch (error) {
        loginMessage.className = "form-message error";
        loginMessage.textContent = error.message;
    } finally {
        logoutButtons.forEach(function (button) { button.disabled = false; });
    }
}

if (logoutButton) logoutButton.addEventListener("click", logoutCitizen);
if (profileLogoutButton) profileLogoutButton.addEventListener("click", logoutCitizen);

const trackingForm = document.getElementById("trackingForm");
const trackingMessage = document.getElementById("trackingMessage");

function showTrackingResult(application) {
    const card = document.createElement("section");
    card.className = "tracking-result-card";
    card.setAttribute("aria-label", "Application tracking result");

    const heading = document.createElement("div");
    heading.className = "tracking-result-heading";
    const label = document.createElement("span");
    label.className = "tracking-result-label";
    label.textContent = "APPLICATION FOUND";
    heading.append(label, createStatusBadge(application.status));

    const service = document.createElement("h3");
    service.textContent = application.service;

    const details = document.createElement("dl");
    details.className = "tracking-result-details";
    [
        ["Reference number", application.reference],
        ["Last updated", formatApplicationDate(application.updatedAt)]
    ].forEach(function (item) {
        const term = document.createElement("dt");
        term.textContent = item[0];
        const value = document.createElement("dd");
        value.textContent = item[1];
        details.append(term, value);
    });

    card.append(heading, service, details);
    trackingMessage.className = "form-message info track-result";
    trackingMessage.replaceChildren(card);
}

if (trackingForm && trackingMessage) {
    trackingForm.addEventListener("submit", async function (event) {
        event.preventDefault();
        trackingMessage.className = "form-message";
        trackingMessage.textContent = "";
        if (signedInRole !== "citizen") {
            trackingMessage.className = "form-message error";
            trackingMessage.textContent = "Sign in with your citizen account to track your applications.";
            window.location.hash = "#login";
            return;
        }

        const reference = trackingForm.elements.reference.value.trim();
        try {
            const response = await fetch("/api/applications/track/" + encodeURIComponent(reference), {
                credentials: "same-origin"
            });
            const result = await readApiResponse(response, "Could not check the application status.");
            showTrackingResult(result.application);
        } catch (error) {
            trackingMessage.className = "form-message error";
            trackingMessage.textContent = error.message;
        }
    });
}
