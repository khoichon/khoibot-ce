const crypto = require("node:crypto");
const fs = require("node:fs");

function keepBrokenCopy(file) {
    for (let attempt = 0; attempt < 5; attempt++) {
        const copy = `${file}.broken-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;
        try {
            fs.copyFileSync(file, copy, fs.constants.COPYFILE_EXCL);
            console.error(`[backup] ${file} could not be read, kept a copy at ${copy}`);
            return copy;
        } catch (error) {
            if (error.code !== "EEXIST") {
                return null;
            }
        }
    }
    return null;
}

module.exports = { keepBrokenCopy };
