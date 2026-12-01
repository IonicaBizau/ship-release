"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

// Isolate everything from the real environment *before* any module that reads
// HOME (e.g. `ul`, used by `abs`) is loaded: no real ~/.gitconfig,
// ~/.github-config.json, ~/.packy.js or ~/.blah-templates.
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), "ship-release-test-"));
const HOME = path.join(SANDBOX, "home");
const BIN = path.join(SANDBOX, "bin");
const NPM_LOG = path.join(SANDBOX, "npm.log");
fs.mkdirSync(HOME);
fs.mkdirSync(BIN);

Object.assign(process.env, {
    HOME,
    NPM_LOG,
    NO_COLOR: "1",
    PATH: `${BIN}${path.delimiter}${process.env.PATH}`,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "Test",
    GIT_AUTHOR_EMAIL: "test@example.com",
    GIT_COMMITTER_NAME: "Test",
    GIT_COMMITTER_EMAIL: "test@example.com"
});
delete process.env.GITHUB_TOKEN;
delete process.env.GH_TOKEN;
delete process.env.FORCE_COLOR;

// A fake `npm` executable: records its arguments and succeeds, so that
// `npm install` and `npm publish` never hit the network or the registry.
fs.writeFileSync(path.join(BIN, "npm"), `#!/bin/sh\necho "$@" >> "$NPM_LOG"\n`, { mode: 0o755 });

/**
 * Replaces a module in the require cache with the given exports.
 */
const stubModule = (name, exports) => {
    const resolved = require.resolve(name);
    require.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports };
};

// Fake npm registry, used through the `pkg.json` stub
const registry = {
    versions: {},
    error: null
};
stubModule("pkg.json", (name, version, cb) => {
    if (registry.error) { return cb(registry.error); }
    const v = registry.versions[name];
    if (!v) { return cb(new Error(`Package \`${name}\` doesn't exist`)); }
    cb(null, { name, version: v });
});

// Fake GitHub API, used through the `gh.js` stub
const github = {
    calls: [],
    repo: { default_branch: "master" },
    reset() {
        this.calls = [];
        this.repo = { default_branch: "master" };
    }
};
stubModule("gh.js", class FakeGitHub {
    constructor(token) { this.token = token; }
    get(url, opts, cb) {
        github.calls.push({ url, data: opts.data, token: this.token });
        if (/\/pulls$/.test(url)) { return cb(null, { html_url: "https://github.com/x/pr/1" }); }
        if (/\/releases$/.test(url)) { return cb(null, { html_url: "https://github.com/x/releases/1" }); }
        cb(null, Object.assign({ full_name: url.replace("repos/", "") }, github.repo));
    }
});

const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

let repoCount = 0;

/**
 * Creates a git repository with a package.json, an initial commit pushed to
 * a local bare `origin` remote, and makes it the current directory.
 */
const createRepo = (pack = {}) => {
    const root = path.join(SANDBOX, `repo-${++repoCount}`);
    const remote = path.join(root, "remote.git");
    const work = path.join(root, "work");
    fs.mkdirSync(root);
    git(root, "init", "-q", "--bare", "-b", "master", remote);
    git(root, "init", "-q", "-b", "master", work);
    git(work, "remote", "add", "origin", remote);
    writeJson(path.join(work, "package.json"), Object.assign({
        name: `test-pkg-${repoCount}`,
        version: "0.0.0",
        main: "index.js",
        license: "MIT",
        repository: { type: "git", url: "git+ssh://git@github.com/someone/test-pkg.git" }
    }, pack));
    fs.writeFileSync(path.join(work, "index.js"), "/**\n * hello\n * Says hello.\n *\n * @name hello\n * @function\n */\nmodule.exports = () => \"hello\";\n");
    git(work, "add", "-A");
    git(work, "commit", "-q", "-m", "init");
    git(work, "push", "-q", "-u", "origin", "master");
    process.chdir(work);
    return {
        work,
        remote,
        git: (...args) => git(work, ...args),
        remoteGit: (...args) => git(remote, ...args),
        pack: () => JSON.parse(fs.readFileSync(path.join(work, "package.json"), "utf8")),
        write: (file, content) => fs.writeFileSync(path.join(work, file), content)
    };
};

const writeJson = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n");

const npmCalls = () => fs.existsSync(NPM_LOG)
    ? fs.readFileSync(NPM_LOG, "utf8").trim().split("\n").filter(Boolean)
    : [];

const resetNpmLog = () => fs.existsSync(NPM_LOG) && fs.unlinkSync(NPM_LOG);

const cleanup = () => {
    process.chdir(os.tmpdir());
    fs.rmSync(SANDBOX, { recursive: true, force: true });
};

module.exports = {
    SANDBOX,
    HOME,
    registry,
    github,
    createRepo,
    writeJson,
    npmCalls,
    resetNpmLog,
    cleanup
};
