const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const output = path.join(root, "dist");
const files = ["index.html", "styles.css", "app.js"];

fs.mkdirSync(output, { recursive: true });
for (const file of files) {
  fs.copyFileSync(path.join(root, file), path.join(output, file));
}

const staticOutput = path.join(output, "static");
fs.mkdirSync(staticOutput, { recursive: true });
for (const file of ["config.js", "validation.js"]) {
  fs.copyFileSync(path.join(root, "static", file), path.join(staticOutput, file));
}
