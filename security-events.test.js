"use strict";

// End-to-end check of the real Express routes. MongoDB is replaced by small in-memory
// fakes, all people and answers are invented, and the log goes to a temporary folder.
// Run with: npm test

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const bcrypt = require("bcryptjs");
const { ObjectId } = require("mongodb");

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "jansetu-events-test-"));
const logFile = path.join(tempDir, "security-events.jsonl");

const CITIZEN = {
    fullname: "Asha Testcitizen",
    email: "asha.testcitizen@example.test",
    phone: "9000000001",
    password: "Fictional-Citizen-Pass-1"
};
const ADMIN = { email: "test.admin@example.test", password: "Fictional-Admin-Pass-1" };
const WRONG_PASSWORD = "Wrong-Fictional-Pass-9";
const citizenHash = bcrypt.hashSync(CITIZEN.password, 4);
const adminHash = bcrypt.hashSync(ADMIN.password, 4);

// Set before the server file is loaded, so real credentials from a local .env are never used.
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/jansetu_tests_never_connected";
process.env.ADMIN_EMAIL = ADMIN.email;
process.env.ADMIN_PASSWORD_HASH = adminHash;
process.env.SECURITY_LOG_FILE = logFile;

const { app, useCollectionsForTesting } = require("./server");
const applicationCatalog = require("./service-catalog");

class FakeCollection {
    constructor() {
        this.docs = [];
    }

    matches(doc, filter) {
        return Object.entries(filter).every(function (entry) {
            const actual = doc[entry[0]];
            const expected = entry[1];
            if (expected instanceof ObjectId) return actual instanceof ObjectId && actual.equals(expected);
            if (expected && typeof expected === "object" && "$gt" in expected) return actual > expected.$gt;
            return actual === expected;
        });
    }

    async insertOne(doc) {
        const stored = { _id: new ObjectId(), ...doc };
        this.docs.push(stored);
        return { insertedId: stored._id };
    }

    async findOne(filter) {
        const doc = this.docs.find((item) => this.matches(item, filter));
        return doc ? { ...doc } : null;
    }

    async deleteOne(filter) {
        const index = this.docs.findIndex((doc) => this.matches(doc, filter));
        if (index >= 0) this.docs.splice(index, 1);
        return { deletedCount: index >= 0 ? 1 : 0 };
    }

    async updateOne(filter, update) {
        const doc = this.docs.find((candidate) => this.matches(candidate, filter));
        if (!doc) return { matchedCount: 0 };
        Object.assign(doc, update.$set);
        return { matchedCount: 1 };
    }
}

const citizens = new FakeCollection();
const sessions = new FakeCollection();
const applications = new FakeCollection();

let server;
let baseUrl;
let scenario;

function resetLog() {
    fs.rmSync(logFile, { force: true });
}

function readRaw() {
    return fs.existsSync(logFile) ? fs.readFileSync(logFile, "utf8") : "";
}

function readEvents() {
    return readRaw().split("\n").filter(Boolean).map(function (line) { return JSON.parse(line); });
}

async function call(method, urlPath, options) {
    const settings = options || {};
    const headers = Object.assign({}, settings.headers || {});
    if (settings.body !== undefined) headers["Content-Type"] = "application/json";
    if (settings.cookie) headers.Cookie = settings.cookie;

    const response = await fetch(baseUrl + urlPath, {
        method,
        headers,
        body: settings.body !== undefined ? JSON.stringify(settings.body) : undefined
    });
    const setCookie = response.headers.get("set-cookie");
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch (error) { json = null; }
    return { status: response.status, text, json, cookie: setCookie ? setCookie.split(";")[0] : null };
}

// Builds a valid, invented application for the first service in the catalog.
function fictionalApplication(service) {
    const details = {};
    const textAnswers = [];
    service.fields.forEach(function (field, index) {
        if (field.type === "select") {
            details[field.name] = field.options[0];
        } else if (field.type === "number") {
            details[field.name] = String(field.min);
        } else if (field.type === "date") {
            details[field.name] = "2020-01-15";
        } else {
            details[field.name] = "Fict-" + index;
            textAnswers.push(details[field.name]);
        }
    });
    return { details, textAnswers };
}

async function runScenario() {
    resetLog();
    const service = applicationCatalog[0];
    const form = fictionalApplication(service);
    const sessionTokens = [];

    const citizenFail = await call("POST", "/api/login", { body: { email: CITIZEN.email, password: WRONG_PASSWORD } });
    const citizenLogin = await call("POST", "/api/login", { body: { email: CITIZEN.email, password: CITIZEN.password } });
    sessionTokens.push(citizenLogin.cookie.split("=")[1]);

    const submit = await call("POST", "/api/applications", {
        cookie: citizenLogin.cookie,
        body: { serviceId: service.id, details: form.details }
    });
    const citizenLogout = await call("POST", "/api/logout", { cookie: citizenLogin.cookie });

    const adminFail = await call("POST", "/api/admin/login", { body: { email: ADMIN.email, password: WRONG_PASSWORD } });
    const adminLogin = await call("POST", "/api/admin/login", { body: { email: ADMIN.email, password: ADMIN.password } });
    sessionTokens.push(adminLogin.cookie.split("=")[1]);

    const applicationId = applications.docs[0]._id.toString();
    const statusChange = await call("PATCH", "/api/admin/applications/" + applicationId + "/status", {
        cookie: adminLogin.cookie,
        body: { status: "Approved" }
    });
    const adminLogout = await call("POST", "/api/logout", { cookie: adminLogin.cookie });

    return {
        service,
        form,
        sessionTokens,
        reference: submit.json && submit.json.application ? submit.json.application.reference : null,
        statuses: {
            citizenFail: citizenFail.status,
            citizenLogin: citizenLogin.status,
            submit: submit.status,
            citizenLogout: citizenLogout.status,
            adminFail: adminFail.status,
            adminLogin: adminLogin.status,
            statusChange: statusChange.status,
            adminLogout: adminLogout.status
        },
        events: readEvents(),
        raw: readRaw()
    };
}

before(async function () {
    citizens.docs.push({
        _id: new ObjectId(),
        fullname: CITIZEN.fullname,
        email: CITIZEN.email,
        phone: CITIZEN.phone,
        passwordHash: citizenHash,
        createdAt: new Date()
    });
    useCollectionsForTesting({
        citizens,
        sessions,
        applications,
        dummyPasswordHash: bcrypt.hashSync("unused-placeholder-value", 4)
    });

    server = app.listen(0, "127.0.0.1");
    await new Promise(function (resolve) { server.once("listening", resolve); });
    baseUrl = "http://127.0.0.1:" + server.address().port;

    scenario = await runScenario();
});

after(function () {
    if (server) {
        server.closeAllConnections();
        server.close();
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
});

test("the existing features still answer as before", function () {
    assert.deepEqual(scenario.statuses, {
        citizenFail: 401,
        citizenLogin: 200,
        submit: 201,
        citizenLogout: 200,
        adminFail: 401,
        adminLogin: 200,
        statusChange: 200,
        adminLogout: 200
    });
    assert.equal(applications.docs[0].status, "Approved", "the database change still happens");
});

test("records logins, logouts, the application and the status change", function () {
    const summary = scenario.events.map(function (event) {
        return event.event_type + ":" + event.outcome + ":" + event.role;
    });
    assert.deepEqual(summary, [
        "login:failure:citizen",
        "login:success:citizen",
        "application_submitted:success:citizen",
        "logout:success:citizen",
        "login:failure:admin",
        "login:success:admin",
        "application_status_changed:success:admin",
        "logout:success:admin"
    ]);

    scenario.events.forEach(function (event) {
        assert.match(event.timestamp, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
        assert.equal(event.source_ip, "127.0.0.1");
        assert.equal(event.app, "jansetu");
    });

    assert.equal(scenario.events[0].reason, "invalid_credentials");
    assert.equal(scenario.events[4].reason, "invalid_credentials");

    const submitted = scenario.events[2];
    assert.equal(submitted.application_ref, scenario.reference);
    assert.equal(submitted.service_id, scenario.service.id);

    const changed = scenario.events[6];
    assert.equal(changed.application_ref, scenario.reference);
    assert.equal(changed.previous_status, "Received");
    assert.equal(changed.new_status, "Approved");
});

test("the log contains no passwords, hashes, session values, personal details or answers", function () {
    const forbidden = [
        CITIZEN.password,
        ADMIN.password,
        WRONG_PASSWORD,
        citizenHash,
        adminHash,
        CITIZEN.fullname,
        "Testcitizen",
        CITIZEN.email,
        CITIZEN.phone,
        ADMIN.email
    ]
        .concat(scenario.sessionTokens)
        .concat(scenario.sessionTokens.map(function (token) {
            return crypto.createHash("sha256").update(token).digest("hex");
        }))
        .concat(scenario.form.textAnswers);

    forbidden.forEach(function (value) {
        assert.ok(!scenario.raw.includes(value), "the log must not contain: " + value.slice(0, 12) + "...");
    });

    const allowedKeys = new Set([
        "timestamp", "app", "event_type", "outcome", "role", "source_ip",
        "reason", "application_ref", "service_id", "previous_status", "new_status"
    ]);
    scenario.events.forEach(function (event) {
        Object.keys(event).forEach(function (key) {
            assert.ok(allowedKeys.has(key), "unexpected log field: " + key);
        });
    });
});

test("forwarded-IP headers are not trusted", async function () {
    const countBefore = readEvents().length;
    await call("POST", "/api/login", {
        headers: {
            "X-Forwarded-For": "203.0.113.99",
            "X-Real-IP": "203.0.113.99",
            Forwarded: "for=203.0.113.99"
        },
        body: { email: CITIZEN.email, password: WRONG_PASSWORD }
    });

    const events = readEvents();
    assert.equal(events.length, countBefore + 1);
    assert.equal(events[events.length - 1].source_ip, "127.0.0.1");
    assert.ok(!readRaw().includes("203.0.113.99"));
});

test("the log file cannot be downloaded through the website", async function () {
    const projectLogs = path.join(__dirname, "..", "logs");
    const probeFile = path.join(projectLogs, "download-probe.jsonl");
    const createdFolder = !fs.existsSync(projectLogs);
    fs.mkdirSync(projectLogs, { recursive: true });
    fs.writeFileSync(probeFile, "fictional-probe-content\n");

    try {
        const plain = await call("GET", "/logs/download-probe.jsonl");
        const encoded = await call("GET", "/%6cogs/download-probe.jsonl");
        assert.equal(plain.status, 404);
        assert.equal(encoded.status, 404);
        assert.ok(!plain.text.includes("fictional-probe-content"));
        assert.ok(!encoded.text.includes("fictional-probe-content"));
    } finally {
        fs.rmSync(probeFile, { force: true });
        if (createdFolder) fs.rmSync(projectLogs, { recursive: true, force: true });
    }
});

test("a log-file problem does not break sign-in", async function () {
    const savedPath = process.env.SECURITY_LOG_FILE;
    const savedConsoleError = console.error;
    // logFile is a file here, so a path "inside" it can never be created.
    process.env.SECURITY_LOG_FILE = path.join(logFile, "nested", "events.jsonl");
    console.error = function () {};
    try {
        const failed = await call("POST", "/api/login", { body: { email: CITIZEN.email, password: WRONG_PASSWORD } });
        assert.equal(failed.status, 401);
        assert.equal(failed.json.error, "Invalid email or password.");
    } finally {
        console.error = savedConsoleError;
        process.env.SECURITY_LOG_FILE = savedPath;
    }
});



