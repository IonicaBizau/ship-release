"use strict";

const spawno = require("spawno").default;
const { spawn } = require("child_process");
const ui = require("./ui");

const format = (cmd, args) => [cmd, ...args].join(" ");

/**
 * Runs a command and rejects if it exits with a non-zero code (`spawno` on
 * its own resolves no matter the exit code). The output is streamed
 * indented and dimmed, unless `quiet` is set.
 *
 * @param {String} cmd The command.
 * @param {Array} args The command arguments.
 * @param {Object} opts Options: `quiet` (Boolean) to not print anything,
 * `allowFail` (Boolean) to resolve even when the command fails.
 * @returns {Promise<Object>} `{ code, stdout, stderr }`
 */
const run = (cmd, args = [], opts = {}) => new Promise((resolve, reject) => {
    const writer = opts.quiet ? null : ui.outputWriter();
    if (!opts.quiet) { ui.command(cmd, args); }

    const proc = spawno(cmd, args, {}, (err, stdout = "", stderr = "", code) => {
        writer && writer.end();
        if (err) { return reject(err); }
        const res = { code, stdout: stdout.trim(), stderr: stderr.trim() };
        if (code !== 0 && !opts.allowFail) {
            const error = new Error(`\`${format(cmd, args)}\` exited with code ${code}.` + (opts.quiet && res.stderr ? `\n${res.stderr}` : ""));
            error.code = code;
            error.result = res;
            return reject(error);
        }
        resolve(res);
    });

    if (writer) {
        proc.stdout.on("data", d => writer.write(d));
        proc.stderr.on("data", d => writer.write(d));
    }
});

/**
 * Runs a command attached to the current terminal (useful for commands which
 * may prompt, such as `npm publish` asking for an OTP).
 *
 * @param {String} cmd The command.
 * @param {Array} args The command arguments.
 * @returns {Promise} Resolves when the command exits successfully.
 */
const runInteractive = (cmd, args = []) => new Promise((resolve, reject) => {
    ui.command(cmd, args);
    spawn(cmd, args, { stdio: "inherit" })
        .on("error", reject)
        .on("exit", code => code === 0
            ? resolve()
            : reject(new Error(`\`${format(cmd, args)}\` exited with code ${code}.`))
        );
});

module.exports = { run, runInteractive };
