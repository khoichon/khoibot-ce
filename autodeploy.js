const { execFile } = require("child_process");
const fs = require("fs");
const path = require("path");
const { log } = require("./logging.js");

// how often we look for new commits, in minutes
const CHECK_MINUTES = Math.max(1, Number(process.env.AUTO_DEPLOY_MINUTES) || 2);

const SAVE_WAIT_MS = 10 * 1000;

let started = false;
let busy = false;
// the commit we already failed to pull, so a broken pull doesnt spam the log every check
let failedAt = null;
let waitingFor = null;

// minutes the newest commit has to sit before we update.
const QUIET_MINUTES = process.env.AUTO_DEPLOY_QUIET_MINUTES === undefined ? 3 : Math.max(0, Number(process.env.AUTO_DEPLOY_QUIET_MINUTES) || 0);
// the same thing in ms, check() compares against this one
const quietMs = QUIET_MINUTES * 60 * 1000;

function git(...args) {
    return run("git", args, 60 * 1000);
}

function run(command, args, timeout) {
    return new Promise((resolve, reject) => {
        execFile(command, args, { cwd: __dirname, timeout }, (error, stdout, stderr) => {
            if (error) {
                reject(new Error(String(stderr || error.message).trim()));
            } else {
                resolve(String(stdout).trim());
            }
        });
    });
}

// saves the pm2 process list so the bot comes back after a reboot too.
// only runs under pm2, and if it fails we just log it and restart anyway
async function pm2Save() {
    if (process.env.pm_id === undefined) {
        return;
    }

    try {
        await run("pm2", ["save"], 30 * 1000);
        log.info("deploy", "ran pm2 save");
    } catch (error) {
        log.error("deploy", "pm2 save failed, restarting anyway:", error.message);
    }
}

async function brokenFile(changed, dir = __dirname) {
    for (const file of changed.split("\n").map(line => line.trim()).filter(line => line.endsWith(".js"))) {
        if (!fs.existsSync(path.join(dir, file))) {
            continue;
        }
        try {
            await run(process.execPath, ["--check", path.join(dir, file)], 30 * 1000);
        } catch (error) {
            return { file, message: error.message.split("\n").slice(0, 4).join(" ") };
        }
    }
    return null;
}

function missingModule(changed, dir = __dirname) {
    for (const file of changed.split("\n").map(line => line.trim()).filter(line => line.endsWith(".js"))) {
        const full = path.join(dir, file);
        if (!fs.existsSync(full)) {
            continue;
        }
        const source = fs.readFileSync(full, "utf8");
        for (const match of source.matchAll(/\brequire\(\s*["'`](\.{1,2}\/[^"'`]+)["'`]\s*\)/g)) {
            try {
                require.resolve(path.resolve(path.dirname(full), match[1]));
            } catch {
                return { file, message: `needs ${match[1]} but that file is not there` };
            }
        }
    }
    return null;
}

const DETOXIFY_PM2_NAME = process.env.DETOXIFY_PM2_NAME || "detoxify";

function detoxifyPython(dir = __dirname) {
    const venv = path.join(dir, "detoxify", "venv", "bin", "python");
    return fs.existsSync(venv) ? venv : "python3";
}

async function brokenPython(changed, dir = __dirname, python = detoxifyPython(dir)) {
    for (const file of changed.split("\n").map(line => line.trim()).filter(line => line.endsWith(".py"))) {
        if (!fs.existsSync(path.join(dir, file))) {
            continue;
        }
        try {
            const source = path.join(dir, file);
            await run(python, ["-c", "import sys; compile(open(sys.argv[1], encoding='utf-8').read(), sys.argv[1], 'exec')", source], 30 * 1000);
        } catch (error) {
            return { file, message: error.message.split("\n").slice(-3).join(" ") };
        }
    }
    return null;
}

function touchesDetoxify(changed) {
    return /^detoxify\//m.test(changed);
}

async function restartDetoxify() {
    if (process.env.pm_id === undefined) {
        return;
    }
    try {
        await run("pm2", ["restart", DETOXIFY_PM2_NAME], 60 * 1000);
        log.info("deploy", `restarted ${DETOXIFY_PM2_NAME} because detoxify/ changed`);
    } catch (error) {
        log.error("deploy", `couldnt restart ${DETOXIFY_PM2_NAME}, restart it by hand:`, error.message);
    }
}

async function check(beforeRestart) {
    if (busy) {
        return;
    }
    busy = true;

    try {
        await git("fetch", "--quiet");
        const behind = Number(await git("rev-list", "--count", "HEAD..@{u}"));
        if (!behind) {
            return;
        }

        const latest = await git("rev-parse", "@{u}");
        if (latest === failedAt) {
            return;
        }

        // hold off until the newest commit has been sitting a few minutes
        if (quietMs > 0) {
            const committedAt = Number(await git("log", "-1", "--format=%ct", "@{u}")) * 1000;
            if (Date.now() - committedAt < quietMs) {
                if (waitingFor !== latest) {
                    waitingFor = latest;
                    log.info("deploy", "new commit found, waiting " + QUIET_MINUTES + " quiet minutes before updating");
                }
                return;
            }
        }

        const before = await git("rev-parse", "HEAD");
        log.info("deploy", `found ${behind} new commit${behind === 1 ? "" : "s"}, pulling`);
        try {
            await git("pull", "--ff-only");
        } catch (error) {
            failedAt = latest;
            log.error("deploy", "couldnt pull, fix it by hand on the pi:", error.message);
            return;
        }

        const changed = await git("diff", "--name-only", before, "HEAD");
        const broken = await brokenFile(changed) || missingModule(changed) || await brokenPython(changed);
        if (broken) {
            failedAt = latest;
            await git("reset", "--keep", before);
            log.error("deploy", `${broken.file} is broken, went back to the old version and not restarting:`, broken.message);
            return;
        }
        if (/^package(-lock)?\.json$/m.test(changed)) {
            log.info("deploy", "dependencies changed, running npm install");
            await run("npm", ["install"], 5 * 60 * 1000);
        }

        if (/^detoxify\/requirements\.txt$/m.test(changed)) {
            log.warn("deploy", "detoxify/requirements.txt changed, install it by hand in detoxify/venv (pip install -r requirements.txt)");
        }

        await pm2Save();

        if (touchesDetoxify(changed)) {
            await restartDetoxify();
        }

        if (beforeRestart) {
            try {
                await waitForSave(beforeRestart);
            } catch (error) {
                log.error("deploy", "saving before the restart failed, restarting anyway:", error.message);
            }
        }
        log.info("deploy", "update finished, restarting the bot");
        process.exit(0);
    } catch (error) {
        log.error("deploy", "auto deploy check failed:", error.message);
    } finally {
        busy = false;
    }
}

async function waitForSave(beforeRestart) {
    let timer;
    const stalled = new Promise(resolve => {
        timer = setTimeout(() => {
            log.error("deploy", "saving before the restart is taking too long, restarting anyway");
            resolve();
        }, SAVE_WAIT_MS);
    });
    try {
        await Promise.race([beforeRestart(), stalled]);
    } finally {
        clearTimeout(timer);
    }
}

// beforeRestart runs right before the process exits, so it can save things like running games
function start({ beforeRestart } = {}) {
    if (started || process.env.ENABLE_AUTO_DEPLOY !== "1") {
        return;
    }
    started = true;

    log.info("deploy", `auto deploy is on, checking github every ${CHECK_MINUTES} minute${CHECK_MINUTES === 1 ? "" : "s"}`);
    setInterval(() => check(beforeRestart), CHECK_MINUTES * 60 * 1000).unref();
}

module.exports = { start, check, brokenFile, missingModule, brokenPython, touchesDetoxify };
