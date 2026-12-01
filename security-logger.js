"use strict";

/*
 * JanSetu security event logger.
 *
 * Writes one JSON object per line (JSON Lines) so a tool such as Wazuh can read
 * the file later. Every line is built from a fixed allow-list of fields. Any
 * other value passed in (a password, a name, an email, a cookie, form answers...)
 * is simply ignored, so it cannot end up in the log by accident.
 */

const fs = require("fs");
const net = require("net");
const path = require("path");

const EVENT_TYPES = new Set(["login", "logout", "application_submitted", "application_status_changed"]);
const OUTCOMES = new Set(["success", "failure"]);
const ROLES = new Set(["citizen", "admin"]);
const REASONS = new Set([
    "invalid_credentials",
    "not_configured",
    "invalid_request",
    "not_found",
    "rejected",
    "server_error"
]);
const APPLICATION_STATUSES = new Set(["Received", "Under Review", "Approved", "Rejected"]);
const APPLICATION_REF_PATTERN = /^JS-[A-F0-9]{12}$/;
const SERVICE_ID_PATTERN = /^[a-z0-9-]{1,40}$/;

// Default location: logs/security-events.jsonl inside the project (ignored by Git).
// Set SECURITY_LOG_FILE to store the log somewhere else, for example outside the project folder.
function logFilePath() {
    const configured = typeof process.env.SECURITY_LOG_FILE === "string"
        ? process.env.SECURITY_LOG_FILE.trim()
        : "";
    return configured ? path.resolve(configured) : path.join(__dirname, "logs", "security-events.jsonl");
}

function normaliseIp(value) {
    if (typeof value !== "string") return null;
    let address = value.trim().split("%")[0];
    if (address.toLowerCase().startsWith("::ffff:") && net.isIPv4(address.slice(7))) {
        address = address.slice(7);
    }
    return net.isIP(address) ? address : null;
}

function buildEntry(event) {
    if (!event || typeof event !== "object") return null;
    if (!EVENT_TYPES.has(event.event_type) || !OUTCOMES.has(event.outcome)) return null;

    const entry = {
        timestamp: new Date().toISOString(),
        app: "jansetu",
        event_type: event.event_type,
        outcome: event.outcome,
        role: ROLES.has(event.role) ? event.role : "unknown"
    };

    const sourceIp = normaliseIp(event.source_ip);
    if (sourceIp) entry.source_ip = sourceIp;
    if (REASONS.has(event.reason)) entry.reason = event.reason;
    if (typeof event.application_ref === "string" && APPLICATION_REF_PATTERN.test(event.application_ref)) {
        entry.application_ref = event.application_ref;
    }
    if (typeof event.service_id === "string" && SERVICE_ID_PATTERN.test(event.service_id)) {
        entry.service_id = event.service_id;
    }
    if (APPLICATION_STATUSES.has(event.previous_status)) entry.previous_status = event.previous_status;
    if (APPLICATION_STATUSES.has(event.new_status)) entry.new_status = event.new_status;

    return entry;
}

// Never throws: a problem with the log file must not break sign-in or applications.
function record(event) {
    try {
        const entry = buildEntry(event);
        if (!entry) return false;

        const file = logFilePath();
        fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o750 });
        fs.appendFileSync(file, JSON.stringify(entry) + "\n", { encoding: "utf8", mode: 0o640 });
        return true;
    } catch (error) {
        console.error("Security event could not be written to the log file.", error && error.code ? error.code : "");
        return false;
    }
}

module.exports = { record, logFilePath };
