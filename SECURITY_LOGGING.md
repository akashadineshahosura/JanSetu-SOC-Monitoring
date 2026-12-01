# JanSetu security event logging

JanSetu is a fictional college project. This feature makes the **server** write a small security log that Wazuh can read later. Wazuh is **not** connected yet, and the SOC dashboard still shows clearly labelled sample data.

## Where the log is

`logs/security-events.jsonl` inside the project. Git ignores it. The server creates the folder and file when the first event happens.

To store it somewhere else (for example outside the project folder), set the environment variable `SECURITY_LOG_FILE` to a full file path before starting the server.

## Format

One JSON object per line (JSON Lines). Example lines:

```json
{"timestamp":"2026-11-29T07:30:12.481Z","app":"jansetu","event_type":"login","outcome":"failure","role":"citizen","source_ip":"127.0.0.1","reason":"invalid_credentials"}
{"timestamp":"2026-11-29T07:31:02.119Z","app":"jansetu","event_type":"application_submitted","outcome":"success","role":"citizen","source_ip":"127.0.0.1","application_ref":"JS-0123456789AB","service_id":"birth-certificate"}
{"timestamp":"2026-11-29T07:32:40.907Z","app":"jansetu","event_type":"application_status_changed","outcome":"success","role":"admin","source_ip":"127.0.0.1","application_ref":"JS-0123456789AB","previous_status":"Received","new_status":"Approved"}
```

| Field | Meaning |
| --- | --- |
| `timestamp` | UTC time |
| `event_type` | `login`, `logout`, `application_submitted`, `application_status_changed` |
| `outcome` | `success` or `failure` |
| `role` | `citizen` or `admin`. For a failed login this is the form that was used, because nobody was verified. |
| `source_ip` | The address of the connection (see "IP addresses" below) |
| `reason` | Only on failures: `invalid_credentials`, `not_configured`, `invalid_request`, `not_found`, `rejected`, `server_error` |
| `application_ref` | The application reference number (for example `JS-0123456789AB`) |
| `service_id` | The service type, such as `birth-certificate` |
| `previous_status`, `new_status` | Only on a successful status change |

## What is never logged

Passwords, password hashes, session cookies or tokens (or their hashes), names, email addresses, phone numbers, and application form answers. The logger only copies values from the fixed list above, and it drops anything that does not match the expected shape. Even if some code passes in extra data by mistake, it does not reach the file.

## How it works

`security-audit.js` adds a small hook to five routes: citizen login, Admin login, logout, application submission and Admin status change. Each hook waits until the route has finished and then records the result using the HTTP status code. The login, session, role-check and database code was not changed. If the log file cannot be written, the website keeps working and prints one short warning.

Things to know:

- A failed login records only that it failed and from which IP. The email and password that were typed are not read.
- A logout is logged only when a real session was ended.
- Logins blocked by the existing rate limiter are not logged. This stops an attacker from flooding the file. The 10 allowed attempts per IP in each 15 minutes are logged.
- Requests rejected because the person is not signed in, or has the wrong role, are not logged yet. Adding that is a good next step for Wazuh rules.

## IP addresses

The server uses the real connection address and ignores headers such as `X-Forwarded-For`, because anyone can fake those. If you later put JanSetu behind a trusted reverse proxy, set Express `trust proxy` to the exact number of proxies, and do not enable it before that.

## The log must not be downloadable

The website serves the whole project folder as static files. To stop the log being downloaded from a browser, any URL containing a `logs` folder name or ending in `.jsonl` returns 404. The tests check this.

## Run and test

```bash
npm install
npm test        # runs all tests; no MongoDB needed
npm start       # normal server, now writing logs/security-events.jsonl
```

The tests use invented people and a temporary log file. The route tests replace MongoDB with a small in-memory fake, and they set their own test admin details, so your real `.env` values are not used.

To look at the log while using the site:

```bash
# macOS / Linux / Kali
tail -f logs/security-events.jsonl
# Windows PowerShell
Get-Content logs\security-events.jsonl -Wait
```

## For later (Wazuh)

On the machine running the Wazuh agent, a `localfile` entry with `<log_format>json</log_format>` and `<location>` set to the full path of `security-events.jsonl` lets Wazuh read it. Plan to rotate or archive the file as it grows.
