"use strict";

// Tests for the logger and the audit hooks. Everything here is fictional test data
// and the log is written to a temporary folder that is deleted afterwards.

const test = require("node:test");
const assert = require("node:assert/strict");
const EventEmitter = require("node:events");
const fs = require("fs");
const os = require("os");
const path = require("path");

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "jansetu-logger-test-"));
const logFile = path.join(tempDir, "security-events.jsonl");
process.env.SECURITY_LOG_FILE = logFile;

const securityLogger = require("./security-logger");
const { createSecurityAudit, blockLogDownloads } = require("./security-audit");

function resetLog() {
    fs.rmSync(logFile, { force: true });
}

function readRaw() {
    return fs.existsSync(logFile) ? fs.readFileSync(logFile, "utf8") : "";
}

function readEvents() {
    return readRaw().split("\n").filter(Boolean).map(function (line) { return JSON.parse(line); });
}

function fakeResponse() {
    const response = new EventEmitter();
    response.statusCode = 200;
    response.locals = {};
    return response;
}

// Runs a middleware, then pretends the route answered with the given status code.
async function runAudit(middleware, request, response, statusCode) {
    await middleware(request, response, function () {});
    response.statusCode = statusCode;
    response.emit("finish");
}

test.after(function () {
    fs.rmSync(tempDir, { recursive: true, force: true });
});

test("writes one JSON line with only the allowed fields", function () {
    resetLog();
    securityLogger.record({
        event_type: "login",
        outcome: "failure",
        role: "citizen",
        reason: "invalid_credentials",
        source_ip: "::ffff:203.0.113.7",
        // None of these may ever reach the log:
        password: "Fictional-Pass-1",
        email: "asha.test@example.test",
        fullname: "Asha Testcitizen",
        phone: "9000000001",
        sessionToken: "fictional-session-token",
        details: { answer: "Fictional answer" }
    });

    const raw = readRaw();
    assert.equal(raw.split("\n").length, 2, "exactly one line plus the final newline");

    const entry = readEvents()[0];
    assert.deepEqual(
        Object.keys(entry).sort(),
        ["app", "event_type", "outcome", "reason", "role", "source_ip", "timestamp"]
    );
    assert.match(entry.timestamp, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/, "UTC time");
    assert.equal(entry.source_ip, "203.0.113.7", "IPv4-mapped address is tidied up");

    ["Fictional-Pass-1", "asha.test", "Asha", "9000000001", "fictional-session-token", "Fictional answer"]
        .forEach(function (secret) {
            assert.ok(!raw.includes(secret), "log must not contain: " + secret);
        });
});

test("drops free text and malformed values instead of logging them", function () {
    resetLog();
    securityLogger.record({
        event_type: "application_status_changed",
        outcome: "success",
        role: "admin",
        source_ip: "not an ip address",
        reason: "Asha Testcitizen was rejected",
        application_ref: "JS-1; Asha Testcitizen",
        service_id: "Birth Certificate for Asha",
        previous_status: "Asha Testcitizen",
        new_status: "Approved"
    });

    const entry = readEvents()[0];
    assert.deepEqual(
        Object.keys(entry).sort(),
        ["app", "event_type", "new_status", "outcome", "role", "timestamp"]
    );
    assert.equal(entry.new_status, "Approved");
    assert.ok(!readRaw().includes("Asha"));
});

test("ignores events with an unknown type or outcome", function () {
    resetLog();
    assert.equal(securityLogger.record({ event_type: "password_dump", outcome: "success" }), false);
    assert.equal(securityLogger.record({ event_type: "login", outcome: "maybe" }), false);
    assert.equal(securityLogger.record(null), false);
    assert.equal(readRaw(), "");
});

test("a log file problem does not throw", function () {
    const blocker = path.join(tempDir, "not-a-folder");
    fs.writeFileSync(blocker, "x");
    const savedPath = process.env.SECURITY_LOG_FILE;
    const savedConsoleError = console.error;
    process.env.SECURITY_LOG_FILE = path.join(blocker, "nested", "events.jsonl");
    console.error = function () {};
    try {
        assert.equal(securityLogger.record({ event_type: "logout", outcome: "success", role: "citizen" }), false);
    } finally {
        console.error = savedConsoleError;
        process.env.SECURITY_LOG_FILE = savedPath;
    }
});

test("audit hooks record login, logout, submission and status change", async function () {
    resetLog();
    const audit = createSecurityAudit({
        lookupSessionRole: async function (request) { return request.fakeSessionRole || null; },
        lookupApplicationSummary: async function () { return { reference: "JS-ABCDEF123456", status: "Received" }; }
    });
    const ip = "127.0.0.1";

    // Failed and successful logins (the typed email and password are never read)
    await runAudit(audit.auditLogin("citizen"), { ip, body: { email: "asha.test@example.test", password: "Fictional-Pass-1" } }, fakeResponse(), 401);
    await runAudit(audit.auditLogin("admin"), { ip }, fakeResponse(), 200);
    await runAudit(audit.auditLogin("admin"), { ip }, fakeResponse(), 503);

    // Logout: logged only when a session existed
    await runAudit(audit.auditLogout, { ip, fakeSessionRole: "citizen" }, fakeResponse(), 200);
    await runAudit(audit.auditLogout, { ip }, fakeResponse(), 200);

    // Application submission
    const submitted = fakeResponse();
    submitted.locals.securityContext = { application_ref: "JS-0123456789AB", service_id: "birth-certificate" };
    await runAudit(audit.auditApplicationSubmit, { ip }, submitted, 201);
    await runAudit(audit.auditApplicationSubmit, { ip }, fakeResponse(), 400);

    // Admin status changes
    await runAudit(audit.auditStatusChange, { ip, params: { applicationId: "x" }, body: { status: "Approved" } }, fakeResponse(), 200);
    await runAudit(audit.auditStatusChange, { ip, params: { applicationId: "x" }, body: { status: "Not A Status" } }, fakeResponse(), 400);

    const events = readEvents();
    const summary = events.map(function (e) { return [e.event_type, e.outcome, e.role, e.reason || "-"].join(":"); });
    assert.deepEqual(summary, [
        "login:failure:citizen:invalid_credentials",
        "login:success:admin:-",
        "login:failure:admin:not_configured",
        "logout:success:citizen:-",
        "application_submitted:success:citizen:-",
        "application_submitted:failure:citizen:invalid_request",
        "application_status_changed:success:admin:-",
        "application_status_changed:failure:admin:invalid_request"
    ]);

    const saved = events[4];
    assert.equal(saved.application_ref, "JS-0123456789AB");
    assert.equal(saved.service_id, "birth-certificate");

    const changed = events[6];
    assert.equal(changed.application_ref, "JS-ABCDEF123456");
    assert.equal(changed.previous_status, "Received");
    assert.equal(changed.new_status, "Approved");

    const rejectedChange = events[7];
    assert.equal(rejectedChange.new_status, undefined, "a failed change records no new status");
    assert.ok(!readRaw().includes("Fictional-Pass-1"));
    assert.ok(!readRaw().includes("asha.test"));
});

test("blocks downloads of log files, even with encoded or odd-case URLs", function () {
    function outcomeFor(requestPath) {
        let outcome = "next";
        const response = {
            status: function (code) { outcome = code; return response; },
            end: function () {}
        };
        blockLogDownloads({ path: requestPath }, response, function () { outcome = "next"; });
        return outcome;
    }

    [
        "/logs/security-events.jsonl",
        "/LOGS/anything.txt",
        "/%6cogs/anything.txt",
        "/logs./anything.txt",
        "/logs%5Csecurity-events.jsonl",
        "/somewhere/else.jsonl",
        "/security-events.jsonl",
        "/%E0%A4%A"
    ].forEach(function (blockedPath) {
        assert.equal(outcomeFor(blockedPath), 404, blockedPath + " should be blocked");
    });

    ["/", "/index.html", "/style.css", "/script.js?v=5", "/api/login", "/service-catalog.js"].forEach(function (allowedPath) {
        assert.equal(outcomeFor(allowedPath), "next", allowedPath + " should be allowed");
    });
});


