"use strict";

require("dotenv").config();

const path = require("path");
const crypto = require("crypto");
const express = require("express");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const bcrypt = require("bcryptjs");
const { MongoClient, ObjectId } = require("mongodb");
const applicationCatalog = require("./service-catalog");
const { createSecurityAudit, blockLogDownloads } = require("./security-audit");

const app = express();
const port = Number(process.env.PORT || 3000);
const sessionCookieName = "jansetu_session";
const sessionDurationMs = 8 * 60 * 60 * 1000;
const adminEmail = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
const adminPasswordHash = (process.env.ADMIN_PASSWORD_HASH || "").trim();
const adminCredentialsConfigured = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail)
    && /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(adminPasswordHash);
const applicationServices = new Map(applicationCatalog.map(function (service) {
    return [service.id, service];
}));
const applicationStatuses = new Set(["Received", "Under Review", "Approved", "Rejected"]);

if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is required.");
}

const mongoClient = new MongoClient(process.env.MONGODB_URI);

// Do not trust X-Forwarded-For style headers: request.ip is the real connection address.
// (This is Express's default; it is written out so it is not changed by accident.)
app.set("trust proxy", false);

app.use(helmet());
app.use(blockLogDownloads);
app.use(express.json({ limit: "16kb" }));
app.use(express.static(__dirname));

const registerLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: "draft-7",
    legacyHeaders: false
});

const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: "draft-7",
    legacyHeaders: false
});

let citizens;
let sessions;
let applications;
let dummyPasswordHash;

function hashSessionToken(token) {
    return crypto.createHash("sha256").update(token).digest("hex");
}

function getSessionToken(request) {
    const cookieHeader = request.headers.cookie || "";
    const cookie = cookieHeader.split(";").map(function (part) {
        return part.trim();
    }).find(function (part) {
        return part.startsWith(sessionCookieName + "=");
    });

    if (!cookie) return null;

    const token = cookie.slice(sessionCookieName.length + 1);
    return /^[a-f0-9]{64}$/.test(token) ? token : null;
}

function setSessionCookie(response, token) {
    const attributes = [
        "Path=/",
        "HttpOnly",
        "SameSite=Lax",
        "Max-Age=" + Math.floor(sessionDurationMs / 1000)
    ];

    if (process.env.NODE_ENV === "production") {
        attributes.push("Secure");
    }

    response.setHeader("Set-Cookie", sessionCookieName + "=" + token + "; " + attributes.join("; "));
}

function clearSessionCookie(response) {
    const attributes = ["Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0", "Expires=Thu, 01 Jan 1970 00:00:00 GMT"];
    if (process.env.NODE_ENV === "production") {
        attributes.push("Secure");
    }
    response.setHeader("Set-Cookie", sessionCookieName + "=; " + attributes.join("; "));
}

async function issueSession(request, response, sessionDetails) {
    const existingToken = getSessionToken(request);
    if (existingToken) {
        await sessions.deleteOne({ tokenHash: hashSessionToken(existingToken) });
    }

    const token = crypto.randomBytes(32).toString("hex");
    await sessions.insertOne({
        ...sessionDetails,
        tokenHash: hashSessionToken(token),
        createdAt: new Date(),
        expiresAt: new Date(Date.now() + sessionDurationMs)
    });
    setSessionCookie(response, token);
}

function requireRole(role) {
    return async function (request, response, next) {
        const token = getSessionToken(request);
        if (!token) {
            return response.status(401).json({ error: "Please sign in to continue." });
        }

        try {
            const session = await sessions.findOne({
                tokenHash: hashSessionToken(token),
                expiresAt: { $gt: new Date() }
            });
            if (!session) {
                clearSessionCookie(response);
                return response.status(401).json({ error: "Please sign in to continue." });
            }

            const sessionRole = session.role || (session.citizenId ? "citizen" : null);
            if (sessionRole !== role) {
                return response.status(403).json({ error: "You do not have permission to access this resource." });
            }

            if (role === "admin") {
                if (!adminCredentialsConfigured || session.adminEmail !== adminEmail) {
                    await sessions.deleteOne({ _id: session._id });
                    clearSessionCookie(response);
                    return response.status(401).json({ error: "Please sign in again." });
                }
                request.admin = { email: session.adminEmail };
            } else {
                const citizen = await citizens.findOne(
                    { _id: session.citizenId },
                    { projection: { fullname: 1, email: 1, phone: 1 } }
                );
                if (!citizen) {
                    await sessions.deleteOne({ _id: session._id });
                    clearSessionCookie(response);
                    return response.status(401).json({ error: "Please sign in again." });
                }
                request.citizen = citizen;
            }

            return next();
        } catch (error) {
            console.error("Access authorization error:", error);
            return response.status(500).json({ error: "Could not verify access." });
        }
    };
}

// Read-only helpers for security logging. They never throw and never change data.
async function lookupSessionRole(request) {
    const token = getSessionToken(request);
    if (!token) return null;

    try {
        const session = await sessions.findOne(
            { tokenHash: hashSessionToken(token) },
            { projection: { role: 1, citizenId: 1 } }
        );
        if (!session) return null;
        return session.role || (session.citizenId ? "citizen" : null);
    } catch (error) {
        return null;
    }
}

async function lookupApplicationSummary(applicationId) {
    if (!ObjectId.isValid(applicationId)) return null;

    try {
        return await applications.findOne(
            { _id: new ObjectId(applicationId) },
            { projection: { reference: 1, status: 1 } }
        );
    } catch (error) {
        return null;
    }
}

const securityAudit = createSecurityAudit({ lookupSessionRole, lookupApplicationSummary });

app.post("/api/register", registerLimiter, async function (request, response) {
    const body = request.body && typeof request.body === "object" ? request.body : {};
    const fullname = typeof body.fullname === "string" ? body.fullname.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const phone = typeof body.phone === "string" ? body.phone.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (fullname.length < 2 || fullname.length > 120) {
        return response.status(400).json({ error: "Enter a valid full name." });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255) {
        return response.status(400).json({ error: "Enter a valid email address." });
    }
    if (!/^[0-9]{10}$/.test(phone)) {
        return response.status(400).json({ error: "Enter a valid 10-digit mobile number." });
    }
    if (password.length < 8 || password.length > 128) {
        return response.status(400).json({ error: "Password must contain 8 to 128 characters." });
    }

    try {
        const passwordHash = await bcrypt.hash(password, 12);
        await citizens.insertOne({
            fullname,
            email,
            phone,
            passwordHash,
            createdAt: new Date()
        });
        return response.status(201).json({ message: "Account registered successfully." });
    } catch (error) {
        if (error.code === 11000) {
            return response.status(409).json({ error: "An account with this email already exists." });
        }
        console.error("Registration database error:", error);
        return response.status(500).json({ error: "Account registration is temporarily unavailable." });
    }
});

app.post("/api/login", loginLimiter, securityAudit.auditLogin("citizen"), async function (request, response) {
    response.setHeader("Cache-Control", "no-store");

    const body = request.body && typeof request.body === "object" ? request.body : {};
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255 || password.length === 0 || password.length > 128) {
        return response.status(401).json({ error: "Invalid email or password." });
    }

    try {
        const citizen = await citizens.findOne({ email });
        const passwordHash = citizen && typeof citizen.passwordHash === "string"
            ? citizen.passwordHash
            : dummyPasswordHash;
        const passwordMatches = await bcrypt.compare(password, passwordHash);

        if (!citizen || !passwordMatches) {
            return response.status(401).json({ error: "Invalid email or password." });
        }

        await issueSession(request, response, {
            role: "citizen",
            citizenId: citizen._id
        });

        return response.json({
            message: "Login successful.",
            role: "citizen",
            citizen: { fullname: citizen.fullname, email: citizen.email }
        });
    } catch (error) {
        console.error("Login database error:", error);
        return response.status(500).json({ error: "Sign-in is temporarily unavailable." });
    }
});

app.post("/api/admin/login", loginLimiter, securityAudit.auditLogin("admin"), async function (request, response) {
    response.setHeader("Cache-Control", "no-store");

    const body = request.body && typeof request.body === "object" ? request.body : {};
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255 || password.length === 0 || password.length > 128) {
        return response.status(401).json({ error: "Invalid email or password." });
    }
    if (!adminCredentialsConfigured) {
        return response.status(503).json({ error: "Admin sign-in is not configured. Follow the setup steps in the README." });
    }

    try {
        const passwordHash = email === adminEmail ? adminPasswordHash : dummyPasswordHash;
        const passwordMatches = await bcrypt.compare(password, passwordHash);
        if (email !== adminEmail || !passwordMatches) {
            return response.status(401).json({ error: "Invalid email or password." });
        }

        await issueSession(request, response, {
            role: "admin",
            adminEmail
        });

        return response.json({
            message: "Admin sign-in successful.",
            role: "admin",
            admin: { email: adminEmail }
        });
    } catch (error) {
        console.error("Admin login error:", error);
        return response.status(500).json({ error: "Admin sign-in is temporarily unavailable." });
    }
});

app.get("/api/me", async function (request, response) {
    response.setHeader("Cache-Control", "no-store");
    const token = getSessionToken(request);

    if (!token) {
        return response.status(401).json({ error: "Please sign in." });
    }

    try {
        const session = await sessions.findOne({
            tokenHash: hashSessionToken(token),
            expiresAt: { $gt: new Date() }
        });

        if (!session) {
            clearSessionCookie(response);
            return response.status(401).json({ error: "Please sign in." });
        }

        if (session.role === "admin") {
            if (!adminCredentialsConfigured || session.adminEmail !== adminEmail) {
                await sessions.deleteOne({ _id: session._id });
                clearSessionCookie(response);
                return response.status(401).json({ error: "Please sign in." });
            }
            return response.json({ role: "admin", admin: { email: session.adminEmail } });
        }

        const citizen = await citizens.findOne(
            { _id: session.citizenId },
            { projection: { fullname: 1, email: 1 } }
        );

        if (!citizen) {
            await sessions.deleteOne({ _id: session._id });
            clearSessionCookie(response);
            return response.status(401).json({ error: "Please sign in." });
        }

        return response.json({ role: "citizen", citizen: { fullname: citizen.fullname, email: citizen.email } });
    } catch (error) {
        console.error("Session lookup error:", error);
        return response.status(500).json({ error: "Could not check the sign-in session." });
    }
});

app.get("/api/services", function (request, response) {
    response.setHeader("Cache-Control", "no-store");
    return response.json({ services: applicationCatalog });
});

app.post("/api/applications", requireRole("citizen"), securityAudit.auditApplicationSubmit, async function (request, response) {
    const body = request.body && typeof request.body === "object" ? request.body : {};
    const serviceId = typeof body.serviceId === "string" ? body.serviceId.trim() : "";
    const service = applicationServices.get(serviceId);
    const submittedDetails = body.details && typeof body.details === "object" && !Array.isArray(body.details)
        ? body.details
        : {};

    if (!service) {
        return response.status(400).json({ error: "Choose a service from the list." });
    }

    const allowedFields = new Set(service.fields.map(function (field) { return field.name; }));
    if (Object.keys(submittedDetails).some(function (name) { return !allowedFields.has(name); })) {
        return response.status(400).json({ error: "The application contains an unexpected field." });
    }

    const details = {};
    for (const field of service.fields) {
        const rawValue = submittedDetails[field.name];
        if (typeof rawValue !== "string") {
            return response.status(400).json({ error: "Complete the " + field.label.toLowerCase() + " field." });
        }

        const value = rawValue.trim();
        if (value.length === 0) {
            return response.status(400).json({ error: "Complete the " + field.label.toLowerCase() + " field." });
        }

        if (field.type === "select" && !field.options.includes(value)) {
            return response.status(400).json({ error: "Choose a valid option for " + field.label.toLowerCase() + "." });
        }

        if (field.type === "number") {
            if (!/^\d{1,12}$/.test(value) || Number(value) < field.min || Number(value) > field.max) {
                return response.status(400).json({ error: "Enter a valid value for " + field.label.toLowerCase() + "." });
            }
            details[field.name] = Number(value);
            continue;
        }

        if (field.type === "date") {
            const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
            if (!dateMatch) {
                return response.status(400).json({ error: "Enter a valid date for " + field.label.toLowerCase() + "." });
            }
            const parsedDate = new Date(Date.UTC(Number(dateMatch[1]), Number(dateMatch[2]) - 1, Number(dateMatch[3])));
            if (parsedDate.toISOString().slice(0, 10) !== value
                || (field.notFuture && value > new Date().toISOString().slice(0, 10))) {
                return response.status(400).json({ error: "Enter a valid date for " + field.label.toLowerCase() + "." });
            }
        } else if (value.length > field.maxLength) {
            return response.status(400).json({ error: field.label + " is too long." });
        }

        details[field.name] = value;
    }

    const now = new Date();
    const reference = "JS-" + crypto.randomBytes(6).toString("hex").toUpperCase();
    const application = {
        reference,
        citizenId: request.citizen._id,
        citizenName: request.citizen.fullname,
        citizenEmail: request.citizen.email,
        citizenPhone: request.citizen.phone,
        serviceId: service.id,
        service: service.label,
        serviceDetails: details,
        status: "Received",
        createdAt: now,
        updatedAt: now
    };

    try {
        await applications.insertOne(application);
        response.locals.securityContext = { application_ref: application.reference, service_id: application.serviceId };
        return response.status(201).json({
            message: "Application submitted successfully.",
            application: {
                reference: application.reference,
                service: application.service,
                status: application.status,
                createdAt: application.createdAt
            }
        });
    } catch (error) {
        console.error("Application submission error:", error);
        return response.status(500).json({ error: "Could not submit the application. Please try again." });
    }
});

app.get("/api/applications", requireRole("citizen"), async function (request, response) {
    response.setHeader("Cache-Control", "no-store");
    try {
        const citizenApplications = await applications.find(
            { citizenId: request.citizen._id },
            { projection: { reference: 1, service: 1, status: 1, createdAt: 1, updatedAt: 1 } }
        ).sort({ createdAt: -1 }).toArray();
        return response.json({
            applications: citizenApplications.map(function (application) {
                return {
                    reference: application.reference,
                    service: application.service,
                    status: application.status,
                    createdAt: application.createdAt,
                    updatedAt: application.updatedAt
                };
            })
        });
    } catch (error) {
        console.error("Citizen applications lookup error:", error);
        return response.status(500).json({ error: "Could not load your applications." });
    }
});

app.get("/api/applications/track/:reference", requireRole("citizen"), async function (request, response) {
    response.setHeader("Cache-Control", "no-store");
    const reference = typeof request.params.reference === "string" ? request.params.reference.trim().toUpperCase() : "";
    try {
        const application = await applications.findOne(
            { reference, citizenId: request.citizen._id },
            { projection: { reference: 1, service: 1, status: 1, createdAt: 1, updatedAt: 1 } }
        );
        if (!application) {
            return response.status(404).json({ error: "No application with that reference was found in your account." });
        }
        return response.json({
            application: {
                reference: application.reference,
                service: application.service,
                status: application.status,
                createdAt: application.createdAt,
                updatedAt: application.updatedAt
            }
        });
    } catch (error) {
        console.error("Application tracking lookup error:", error);
        return response.status(500).json({ error: "Could not check the application status." });
    }
});

app.get("/api/admin/applications", requireRole("admin"), async function (request, response) {
    response.setHeader("Cache-Control", "no-store");
    try {
        const allApplications = await applications.find({}).sort({ createdAt: -1 }).toArray();
        return response.json({
            applications: allApplications.map(function (application) {
                return {
                    id: application._id.toString(),
                    reference: application.reference,
                    fullname: application.citizenName,
                    email: application.citizenEmail,
                    phone: application.citizenPhone,
                    service: application.service,
                    serviceId: application.serviceId,
                    serviceDetails: application.serviceDetails,
                    status: application.status,
                    createdAt: application.createdAt,
                    updatedAt: application.updatedAt
                };
            })
        });
    } catch (error) {
        console.error("Admin applications lookup error:", error);
        return response.status(500).json({ error: "Could not load the application list." });
    }
});

app.patch("/api/admin/applications/:applicationId/status", requireRole("admin"), securityAudit.auditStatusChange, async function (request, response) {
    const body = request.body && typeof request.body === "object" ? request.body : {};
    const status = typeof body.status === "string" ? body.status.trim() : "";
    const applicationId = request.params.applicationId;

    if (!ObjectId.isValid(applicationId)) {
        return response.status(400).json({ error: "Invalid application identifier." });
    }
    if (!applicationStatuses.has(status)) {
        return response.status(400).json({ error: "Choose a valid application status." });
    }

    try {
        const result = await applications.updateOne(
            { _id: new ObjectId(applicationId) },
            { $set: { status, updatedAt: new Date() } }
        );
        if (result.matchedCount === 0) {
            return response.status(404).json({ error: "Application not found." });
        }
        return response.json({ message: "Application status updated.", status });
    } catch (error) {
        console.error("Admin application update error:", error);
        return response.status(500).json({ error: "Could not update the application status." });
    }
});

app.post("/api/logout", securityAudit.auditLogout, async function (request, response) {
    response.setHeader("Cache-Control", "no-store");
    const token = getSessionToken(request);

    try {
        if (token) {
            await sessions.deleteOne({ tokenHash: hashSessionToken(token) });
        }

        clearSessionCookie(response);
        return response.json({ message: "You have been signed out." });
    } catch (error) {
        console.error("Logout database error:", error);
        return response.status(500).json({ error: "Could not sign out. Please try again." });
    }
});

app.use("/api", function (request, response) {
    response.status(404).json({ error: "API route not found." });
});

app.use(function (request, response) {
    response.sendFile(path.join(__dirname, "index.html"));
});

async function startServer() {
    await mongoClient.connect();
    const database = mongoClient.db();
    citizens = database.collection("citizens");
    sessions = database.collection("sessions");
    applications = database.collection("applications");
    await citizens.createIndex({ email: 1 }, { unique: true });
    await sessions.createIndex({ tokenHash: 1 }, { unique: true });
    await sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await applications.createIndex({ reference: 1 }, { unique: true });
    await applications.createIndex({ citizenId: 1, createdAt: -1 });
    dummyPasswordHash = await bcrypt.hash(crypto.randomBytes(32).toString("hex"), 12);

    app.listen(port, function () {
        console.log("JanSetu server listening on http://localhost:" + port);
        console.log("MongoDB connected to database: " + database.databaseName);
    });
}

// Used only by automated tests, which supply in-memory collections instead of MongoDB.
function useCollectionsForTesting(testCollections) {
    citizens = testCollections.citizens;
    sessions = testCollections.sessions;
    applications = testCollections.applications;
    dummyPasswordHash = testCollections.dummyPasswordHash;
}

if (require.main === module) {
    startServer().catch(function (error) {
        console.error("Could not start server or connect to MongoDB:", error);
        process.exitCode = 1;
    });
}

module.exports = { app, useCollectionsForTesting };
