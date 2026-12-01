"use strict";

const Logger = require("bug-killer");

const useColor = !process.env.NO_COLOR && (process.env.FORCE_COLOR || process.stdout.isTTY);
const paint = (open, close) => s => useColor ? `\u001b[${open}m${s}\u001b[${close}m` : String(s);

const c = {
    bold: paint(1, 22),
    dim: paint(2, 22),
    red: paint(31, 39),
    green: paint(32, 39),
    yellow: paint(33, 39),
    cyan: paint(36, 39),
    magenta: paint(35, 39)
};

const out = s => ui.silent || process.stdout.write(s + "\n");

let stepNo = 0;
let startedAt = Date.now();

const elapsed = () => {
    const ms = Date.now() - startedAt;
    return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
};

/**
 * Small helpers for consistent terminal output.
 */
const ui = {
    c,

    /** When `true`, nothing is printed (useful in tests). */
    silent: false,

    /** Prints the command header, e.g. `🚢 ship-release publish  my-pkg@1.2.3`. */
    header(command, subtitle) {
        stepNo = 0;
        startedAt = Date.now();
        out("");
        out(`${c.bold(c.magenta("🚢 ship-release"))} ${c.bold(command)}${subtitle ? "  " + c.dim(subtitle) : ""}`);
        out("");
    },

    /** Starts a new numbered step. */
    step(msg) {
        stepNo += 1;
        out(`${c.cyan(c.bold(String(stepNo).padStart(2)))} ${c.dim("›")} ${c.bold(msg)}`);
    },

    info(msg) { out(`   ${c.dim("ℹ " + msg)}`); },
    success(msg) { out(`   ${c.green("✔")} ${msg}`); },
    warn(msg) { out(`   ${c.yellow("⚠")} ${c.yellow(msg)}`); },

    /** Prints a command that is about to run. */
    command(cmd, args) {
        const quote = a => /[\s"'$]/.test(a) ? JSON.stringify(a) : a;
        out(`   ${c.dim("$ " + [cmd, ...args].map(quote).join(" "))}`);
    },

    /** Returns a stream-like writer printing subprocess output indented and dimmed. */
    outputWriter() {
        let buffer = "";
        const flush = line => out(`   ${c.dim("│ " + line)}`);
        return {
            write(chunk) {
                buffer += chunk.toString();
                const lines = buffer.split(/\r?\n/);
                buffer = lines.pop();
                lines.filter(l => l.trim()).forEach(flush);
            },
            end() {
                if (buffer.trim()) { flush(buffer); }
                buffer = "";
            }
        };
    },

    /** Prints the final summary: a list of `[label, value]` pairs. */
    done(rows = []) {
        out("");
        out(`${c.green(c.bold("✔ Done"))} ${c.dim("in " + elapsed())}`);
        const width = Math.max(0, ...rows.map(([k]) => k.length));
        rows.filter(([, v]) => v).forEach(([k, v]) => out(`  ${c.dim(k.padEnd(width))}  ${v}`));
        out("");
    },

    /** Prints an error (with the stack trace when DEBUG is set). */
    error(err) {
        out("");
        out(`${c.red(c.bold("✖ Failed"))} ${c.dim("after " + elapsed() + (stepNo ? `, at step ${stepNo}` : ""))}`);
        if (process.env.DEBUG) {
            Logger.log(err, "error");
        } else {
            out(`  ${c.red(err && err.message || err)}`);
        }
        out("");
    }
};

module.exports = ui;
