"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

const APP_VERSION = require("./package.json").version;
const RELEASE_API_URL =
    "https://api.github.com/repos/420-cloud/Endless-Party-Tool/releases/latest";
const RELEASE_ASSET_NAME = "EndlessAPI.exe";
const MAX_ASSET_SIZE = 250 * 1024 * 1024;

function parseVersion(value) {
    const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(value).trim());
    return match ? match.slice(1).map(Number) : null;
}

function isNewerVersion(candidate, current) {
    const candidateParts = parseVersion(candidate);
    const currentParts = parseVersion(current);
    if (!candidateParts || !currentParts) {
        return false;
    }

    for (let index = 0; index < candidateParts.length; index++) {
        if (candidateParts[index] !== currentParts[index]) {
            return candidateParts[index] > currentParts[index];
        }
    }

    return false;
}

function powershellLiteral(value) {
    return `'${String(value).replace(/'/g, "''")}'`;
}

function createReplacementScript(sourcePath, targetPath) {
    const backupPath = `${targetPath}.previous`;
    const logPath = path.join(os.tmpdir(), "EndlessAPI-update.log");
    return `
$ErrorActionPreference = 'Stop'
$sourcePath = ${powershellLiteral(sourcePath)}
$targetPath = ${powershellLiteral(targetPath)}
$backupPath = ${powershellLiteral(backupPath)}
$logPath = ${powershellLiteral(logPath)}
$oldProcessId = ${process.pid}

while (Get-Process -Id $oldProcessId -ErrorAction SilentlyContinue) {
    Start-Sleep -Milliseconds 250
}

try {
    if (Test-Path -LiteralPath $backupPath) {
        Remove-Item -LiteralPath $backupPath -Force
    }
    Move-Item -LiteralPath $targetPath -Destination $backupPath -Force
    Move-Item -LiteralPath $sourcePath -Destination $targetPath -Force
    Start-Process -FilePath $targetPath
    Remove-Item -LiteralPath $backupPath -Force -ErrorAction SilentlyContinue
} catch {
    $_ | Out-String | Out-File -FilePath $logPath -Append -Encoding utf8
    if (Test-Path -LiteralPath $backupPath) {
        Remove-Item -LiteralPath $targetPath -Force -ErrorAction SilentlyContinue
        Move-Item -LiteralPath $backupPath -Destination $targetPath -Force
    }
    if (Test-Path -LiteralPath $targetPath) {
        Start-Process -FilePath $targetPath
    }
    Remove-Item -LiteralPath $sourcePath -Force -ErrorAction SilentlyContinue
} finally {
    Remove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue
}
`;
}

function launchReplacement(scriptPath) {
    return new Promise((resolve, reject) => {
        const child = spawn(
            "powershell.exe",
            [
                "-NoLogo",
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
                scriptPath
            ],
            {
                detached: true,
                stdio: "ignore",
                windowsHide: true
            }
        );

        child.once("error", reject);
        child.once("spawn", () => {
            child.unref();
            resolve();
        });
    });
}

async function checkForUpdates() {
    if (!process.pkg) {
        return false;
    }

    console.log(`Checking for updates (v${APP_VERSION})...`);

    // Slow the check down to a random 6-10 seconds with a progress bar
    const waitMs = 6000 + Math.random() * 4000;
    const barWidth = 24;
    const steps = 40;
    for (let step = 0; step <= steps; step++) {
        const filled = Math.round((step / steps) * barWidth);
        const bar = `${"#".repeat(filled)}${".".repeat(barWidth - filled)}`;
        process.stdout.write(`\r\x1b[2K [${bar}] ${String(Math.round((step / steps) * 100)).padStart(3, " ")}%`);
        await new Promise(resolve => setTimeout(resolve, waitMs / steps));
    }
    process.stdout.write("\r\x1b[2K");

    let releaseResponse;
    try {
        releaseResponse = await fetch(RELEASE_API_URL, {
            headers: {
                Accept: "application/vnd.github+json",
                "User-Agent": "Endless-Nodejs-Updater"
            },
            signal: AbortSignal.timeout(15000)
        });
    } catch (error) {
        console.log(`Update check failed: ${error.message}. Continuing.`);
        return false;
    }

    if (!releaseResponse.ok) {
        console.log(
            `Update check failed: GitHub returned HTTP ${releaseResponse.status}. Continuing.`
        );
        return false;
    }

    let release;
    try {
        release = await releaseResponse.json();
    } catch (error) {
        console.log(`Update metadata was invalid: ${error.message}. Continuing.`);
        return false;
    }

    const latestVersion = release && release.tag_name;
    if (!parseVersion(latestVersion)) {
        console.log("Update check skipped: the latest release tag is not vX.Y.Z.");
        return false;
    }

    if (!isNewerVersion(latestVersion, APP_VERSION)) {
        console.log(`Endless API Client v${APP_VERSION} is up to date.`);
        return false;
    }

    const asset = Array.isArray(release.assets)
        ? release.assets.find(item => item.name === RELEASE_ASSET_NAME)
        : null;
    const digestMatch = asset &&
        typeof asset.digest === "string" &&
        /^sha256:[a-f0-9]{64}$/i.exec(asset.digest);

    if (!asset || !digestMatch || typeof asset.browser_download_url !== "string") {
        console.log(
            `Update v${latestVersion} was not installed: the release asset or SHA-256 digest is missing.`
        );
        return false;
    }

    let downloadUrl;
    try {
        downloadUrl = new URL(asset.browser_download_url);
    } catch {
        console.log("Update was not installed: the download URL is invalid.");
        return false;
    }

    if (
        downloadUrl.protocol !== "https:" ||
        downloadUrl.hostname !== "github.com" ||
        !downloadUrl.pathname.startsWith(
            "/420-cloud/Endless-Nodejs/releases/download/"
        )
    ) {
        console.log("Update was not installed: the download URL is not trusted.");
        return false;
    }

    let temporaryExecutable;
    let scriptPath;
    try {
        const downloadResponse = await fetch(downloadUrl, {
            headers: { "User-Agent": "Endless-Nodejs-Updater" },
            signal: AbortSignal.timeout(120000)
        });
        if (!downloadResponse.ok) {
            throw new Error(`asset download returned HTTP ${downloadResponse.status}`);
        }

        const declaredSize = Number(downloadResponse.headers.get("content-length"));
        if (Number.isFinite(declaredSize) && declaredSize > MAX_ASSET_SIZE) {
            throw new Error("release asset exceeds the 250 MB limit");
        }

        const chunks = [];
        let totalSize = 0;
        for await (const chunk of downloadResponse.body) {
            totalSize += chunk.length;
            if (totalSize > MAX_ASSET_SIZE) {
                throw new Error("release asset exceeds the 250 MB limit");
            }
            chunks.push(Buffer.from(chunk));
        }

        const executable = Buffer.concat(chunks, totalSize);
        const actualDigest = crypto.createHash("sha256").update(executable).digest("hex");
        const expectedDigest = digestMatch[0].slice("sha256:".length);
        if (actualDigest.toLowerCase() !== expectedDigest.toLowerCase()) {
            throw new Error("release asset SHA-256 digest does not match");
        }

        const targetPath = process.execPath;
        temporaryExecutable = path.join(
            path.dirname(targetPath),
            `.EndlessAPI-${crypto.randomUUID()}.tmp.exe`
        );
        fs.writeFileSync(temporaryExecutable, executable, { flag: "wx" });

        scriptPath = path.join(os.tmpdir(), `EndlessAPI-${crypto.randomUUID()}.ps1`);
        fs.writeFileSync(
            scriptPath,
            createReplacementScript(temporaryExecutable, targetPath),
            "utf8"
        );

        await launchReplacement(scriptPath);
        console.log(`Installing v${latestVersion}; the app will restart shortly.`);
        return true;
    } catch (error) {
        if (temporaryExecutable && fs.existsSync(temporaryExecutable)) {
            fs.unlinkSync(temporaryExecutable);
        }
        if (scriptPath && fs.existsSync(scriptPath)) {
            fs.unlinkSync(scriptPath);
        }
        console.log(`Update failed: ${error.message}. Continuing with v${APP_VERSION}.`);
        return false;
    }
}

module.exports = { checkForUpdates };
