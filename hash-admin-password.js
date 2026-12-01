"use strict";

const bcrypt = require("bcryptjs");
const input = process.stdin;
const output = process.stdout;
let password = "";
let finished = false;

if (!input.isTTY || typeof input.setRawMode !== "function") {
    console.error("Run this command in an interactive terminal so the password can be entered privately.");
    process.exit(1);
}

function finishInput() {
    if (finished) return;
    finished = true;
    input.setRawMode(false);
    input.pause();
    output.write("\n");
}

output.write("Enter a new admin password (12 to 72 UTF-8 bytes): ");
input.setEncoding("utf8");
input.setRawMode(true);
input.resume();

input.on("data", async function (chunk) {
    for (const character of chunk) {
        if (character === "\u0003") {
            finishInput();
            password = "";
            output.write("Password hash generation cancelled.\n");
            process.exitCode = 1;
            return;
        }

        if (character === "\r" || character === "\n") {
            finishInput();
            const passwordBytes = Buffer.byteLength(password, "utf8");
            if (passwordBytes < 12 || passwordBytes > 72) {
                password = "";
                console.error("Choose a password between 12 and 72 UTF-8 bytes.");
                process.exitCode = 1;
                return;
            }

            try {
                const passwordHash = await bcrypt.hash(password, 12);
                password = "";
                output.write("Copy this hash into ADMIN_PASSWORD_HASH in your local .env file:\n");
                output.write(passwordHash + "\n");
                output.write("Keep the hash private and never commit or share it.\n");
            } catch (error) {
                password = "";
                console.error("Could not generate the password hash:", error.message);
                process.exitCode = 1;
            }
            return;
        }

        if (character === "\u007f" || character === "\b") {
            const characters = Array.from(password);
            if (characters.length > 0) {
                characters.pop();
                password = characters.join("");
                output.write("\b \b");
            }
            continue;
        }

        if (character >= " ") {
            password += character;
            output.write("*");
        }
    }
});
