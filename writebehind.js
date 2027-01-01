const SAVE_DELAY_MS = 1500;

const flushes = new Set();

function flushAll() {
    for (const flush of flushes) {
        flush();
    }
}

function saveOnExit() {
    process.on("exit", flushAll);
    for (const [signal, exitCode] of [["SIGINT", 130], ["SIGTERM", 143]]) {
        process.on(signal, () => {
            flushAll();
            if (process.listenerCount(signal) === 1) {
                process.exit(exitCode);
            }
        });
    }
}

function writeBehind(write, delayMs = SAVE_DELAY_MS) {
    let timer = null;

    function flush() {
        if (!timer) {
            return;
        }
        clearTimeout(timer);
        timer = null;
        write();
    }

    if (!flushes.size) {
        saveOnExit();
    }
    flushes.add(flush);

    return () => {
        if (!timer) {
            timer = setTimeout(flush, delayMs);
            timer.unref();
        }
    };
}

module.exports = { writeBehind };
