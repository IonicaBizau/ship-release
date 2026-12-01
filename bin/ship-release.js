#!/usr/bin/env node
"use strict";

const path = require("path");
const Tilda = require("tilda");
const pp = require("package-json-path");
const shipRelease = require("../lib");
const ui = require("../lib/ui");

/**
 * Wraps a command: prints the header, runs it, then prints a summary built
 * from the result (or the error, setting a non-zero exit code).
 */
const projectLabel = () => {
    try {
        const pack = require(pp(process.cwd()));
        return `${pack.name}@${pack.version}`;
    } catch (e) {
        return path.basename(process.cwd());
    }
};

const command = (name, fn, summary) => async action => {
    ui.header(name, projectLabel());
    try {
        const res = await fn(action.options);
        ui.done(summary(res));
    } catch (err) {
        ui.error(err);
        process.exitCode = 1;
    }
};

const app = new Tilda(`${__dirname}/../package.json`, {
    examples: [
        "ship-release branch -m 'Fix the parser'",
        "ship-release bump -V minor",
        "ship-release publish -d 'Fixed the parser.'"
    ],
    notes: "The GitHub token is read from --token, GITHUB_TOKEN/GH_TOKEN or ~/.github-config.json ({ \"token\": \"...\" })."
}).action([{
    name: "branch",
    desc: "Creates a new branch and commits the changes.",
    options: [{
        name: "message",
        opts: ["m", "message"],
        desc: "The commit message.",
        type: String,
        default: "Working on the new version."
    }, {
        name: "name",
        opts: ["n", "name"],
        desc: "The branch name.",
        type: String,
        default: "new-version"
    }]
}, {
    name: "bump",
    desc: "Bumps the version and creates a new branch.",
    options: [{
        name: "version",
        opts: ["V", "bump-version"],
        desc: "The semver part to bump (major|minor|patch).",
        type: String,
        default: "patch"
    }, {
        opts: ["c", "current-branch"],
        desc: "Commit on the current branch instead of creating a new one (default: true unless on the default branch).",
        type: Boolean
    }, {
        name: "branch",
        opts: ["b", "branch"],
        desc: "The branch name to switch to.",
        type: String,
        default: "new-version"
    }]
}, {
    name: "publish",
    desc: "Creates a pull request with the changes, merges it in the main branch, publishes it on npm and creates a GitHub release.",
    options: [{
        name: "token",
        opts: ["T", "token"],
        desc: "The GitHub token.",
        type: String
    }, {
        name: "title",
        opts: ["t", "title"],
        desc: "The pull request title (default: \"<pack.name> <pack.version>\").",
        type: String
    }, {
        name: "description",
        opts: ["d", "description"],
        desc: "The pull request/release description.",
        type: String
    }, {
        name: "base",
        opts: ["b", "base-branch"],
        desc: "The base branch (defaults to the repository main branch).",
        type: String
    }, {
        name: "config",
        opts: ["c", "config-path"],
        desc: "The path to a json/js file exporting the options (token, title, body, baseBranch).",
        type: String
    }]
}]).on("branch", command("branch", o => shipRelease.branch({
    name: o.name.value,
    message: o.message.value
}), r => [["Branch", r.branch]])).on("bump", command("bump", o => shipRelease.bump({
    type: o.bumpVersion.value,
    currentBranch: o.currentBranch.is_provided ? o.currentBranch.value : undefined,
    branch: o.branch.value
}), r => [
    ["Version", `${r.previous || "unpublished"} → ${ui.c.green(ui.c.bold(r.version))}`],
    ["Branch", r.branch],
    ["Next", ui.c.dim("ship-release publish -d \"<what changed>\"")]
])).on("publish", command("publish", o => shipRelease.publish({
    token: o.token.value,
    title: o.title.value,
    body: o.description.value,
    baseBranch: o.baseBranch.value,
    configPath: o.configPath.value
}), r => [
    ["Package", ui.c.green(ui.c.bold(`${r.pack.name}@${r.pack.version}`))],
    ["npm", `https://www.npmjs.com/package/${r.pack.name}`],
    ["Pull request", r.pullRequest && r.pullRequest.html_url],
    ["Release", r.release.html_url]
])).main(() => {
    app.displayHelp();
});
