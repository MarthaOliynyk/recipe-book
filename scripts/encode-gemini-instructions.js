const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const instructionsPath = path.join(__dirname, "..", "private", "ai-instructions.md");
const instructions = fs.readFileSync(instructionsPath);
process.stdout.write(`${zlib.gzipSync(instructions).toString("base64")}\n`);
