"use strict";

/*
 * Small Express middleware that records security events.
 *
 * Each one waits for the response to finish and then writes a single event
 * based on the HTTP status code. The existing route code is not changed, so
 * authentication, role checks and database behaviour stay exactly as they were.
 */

const path = require("path");
const securityLogger = require("./security-logger");

function isSuccess(statusCode) {
    return statusCode >= 200 && statusCode < 300;
}

function failureReason(eventType, statusCode) {
    if (eventType === "login") {
        if (statusCode === 503) return "not_configured";
        if (statusCode >= 500) return "server_error";
        return "invalid_credentials";
    }
    if (statusCode >= 500) return "server_error";
    if (statusCode === 400) return "invalid_request";
    if (statusCode === 404) return "not_found";
    return "rejected";
}

function recordWhenFinished(response, buildEvent) {
    response.once("finish", function () {
        try {
            securityLogger.record(buildEvent(response.statusCode));
        } catch (error) {
            console.error("Security event could not be prepared.");
        }
    });
}

/*
 * lookupSessionRole(request)        -> "citizen" | "admin" | null (read-only, must never throw)
 * lookupApplicationSummary(id)      -> { reference, status } | null (read-only, must never throw)
 */
function createSecurityAudit(dependencies) {
    const lookupSessionRole = dependencies.lookupSessionRole;
    const lookupApplicationSummary = dependencies.lookupApplicationSummary;

    // The role is the form that was used (citizen or admin), because a failed
    // sign-in has no verified account. Email addresses and passwords are never read here.
    function auditLogin(role) {
        return function (request, response, next) {
            recordWhenFinished(response, function (statusCode) {
                const succeeded = isSuccess(statusCode);
                return {
                    event_type: "login",
                    outcome: succeeded ? "success" : "failure",
                    role,
                    source_ip: request.ip,
                    reason: succeeded ? undefined : failureReason("login", statusCode)
                };
            });
            next();
        };
    }

    // Only logs when a real session was being ended, so anonymous calls cannot fill the log.
    async function auditLogout(request, response, next) {
        let role = null;
        try {
            role = await lookupSessionRole(request);
        } catch (error) {
            role = null;
        }

        if (role) {
            recordWhenFinished(response, function (statusCode) {
                const succeeded = isSuccess(statusCode);
                return {
                    event_type: "logout",
                    outcome: succeeded ? "success" : "failure",
                    role,
                    source_ip: request.ip,
                    reason: succeeded ? undefined : failureReason("logout", statusCode)
                };
            });
        }
        next();
    }

    // Use after requireRole("citizen"). The route sets response.locals.securityContext
    // to { application_ref, service_id } once the application is saved.
    function auditApplicationSubmit(request, response, next) {
        recordWhenFinished(response, function (statusCode) {
            const succeeded = isSuccess(statusCode);
            const context = response.locals && response.locals.securityContext
                ? response.locals.securityContext
                : {};
            return {
                event_type: "application_submitted",
                outcome: succeeded ? "success" : "failure",
                role: "citizen",
                source_ip: request.ip,
                reason: succeeded ? undefined : failureReason("application_submitted", statusCode),
                application_ref: context.application_ref,
                service_id: context.service_id
            };
        });
        next();
    }

    // Use after requireRole("admin"). Reads the application's reference and current
    // status (read-only) so the log shows what changed, never who the applicant is.
    async function auditStatusChange(request, response, next) {
        let summary = null;
        try {
            summary = await lookupApplicationSummary(request.params.applicationId);
        } catch (error) {
            summary = null;
        }
        const requestedStatus = request.body && typeof request.body.status === "string"
            ? request.body.status.trim()
            : undefined;

        recordWhenFinished(response, function (statusCode) {
            const succeeded = isSuccess(statusCode);
            return {
                event_type: "application_status_changed",
                outcome: succeeded ? "success" : "failure",
                role: "admin",
                source_ip: request.ip,
                reason: succeeded ? undefined : failureReason("application_status_changed", statusCode),
                application_ref: summary ? summary.reference : undefined,
                previous_status: succeeded && summary ? summary.status : undefined,
                new_status: succeeded ? requestedStatus : undefined
            };
        });
        next();
    }

    return { auditLogin, auditLogout, auditApplicationSubmit, auditStatusChange };
}

/*
 * The site serves the whole project folder as static files, so a log file inside
 * the project would be downloadable from the browser. This refuses any request for
 * a "logs" folder or a .jsonl file (also when the URL is encoded or uses
 * different capital letters). Place it before express.static().
 */
function blockLogDownloads(request, response, next) {
    let requested;
    try {
        requested = decodeURIComponent(request.path);
    } catch (error) {
        return response.status(404).end();
    }

    const logFileName = path.basename(securityLogger.logFilePath()).toLowerCase();
    const blocked = requested.replace(/\\/g, "/").toLowerCase().split("/").some(function (segment) {
        const cleaned = segment.replace(/[. ]+$/, "");
        return cleaned === "logs" || cleaned.endsWith(".jsonl") || cleaned === logFileName;
    });

    return blocked ? response.status(404).end() : next();
}

module.exports = { createSecurityAudit, blockLogDownloads };
