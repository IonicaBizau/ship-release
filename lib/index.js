"use strict";

const ui = require("./ui");
const rJson = require("r-json");
const wJson = require("w-json");
const pkgJson = require("pkg.json");
const packy = require("packy");
const Semver = require("semver");
const pp = require("package-json-path");
const abs = require("abs").default;
const findValue = require("find-value").default;
const gitUrlParse = require("git-url-parse");
const barbe = require("barbe");
const mapO = require("map-o");
const ul = require("ul").default;

const git = require("./git");
const { run, runInteractive } = require("./exec");
const { GitHubClient, resolveToken } = require("./github");

const BLAH_PATH = require.resolve("blah/bin/blah");
const BUMP_TYPES = ["major", "minor", "patch", "premajor", "preminor", "prepatch", "prerelease"];

// Fetches the latest published version of a package from npm.
// Resolves `null` if the package was never published.
const latestPublishedVersion = name => new Promise((resolve, reject) => {
    pkgJson(name, "latest", (err, json) => {
        if (err) {
            return String(err.message).includes("doesn't exist") ? resolve(null) : reject(err);
        }
        resolve(json.version);
    });
});

// Applies the `~/.packy.js(on)` defaults (if any) to the package.json file.
const applyPackyDefaults = packPath => {
    let defaults = null;
    try {
        defaults = require(abs("~/.packy"));
    } catch (e) {
        if (e.code === "MODULE_NOT_FOUND") { return Promise.resolve(false); }
        throw e;
    }
    ui.step("Applying the packy defaults to package.json");
    return new Promise((resolve, reject) => {
        packy(packPath, defaults, err => err ? reject(err) : resolve(true));
    });
};

/**
 * branch
 * Creates (or resets) a branch, commits all the changes and pushes it.
 *
 * @name branch
 * @function
 * @param {Object} opts An object containing:
 *
 *  - `name` (String): The branch name (default: `"new-version"`).
 *  - `message` (String): The commit message (default: `"Working on the new version."`).
 *
 * @returns {Promise<Object>} `{ branch }`
 */
const branch = async (opts = {}) => {
    const { name = "new-version", message = "Working on the new version." } = opts;
    await git.checkoutNew(name);
    await git.commitAll(message);
    return { branch: name };
};

/**
 * computeNextVersion
 * Computes the next version of a package based on its latest npm release.
 * Packages which were never published, or are still on `0.x.x`, get `1.0.0`.
 *
 * @name computeNextVersion
 * @function
 * @param {String} name The package name.
 * @param {String} type The semver increment (`major`, `minor`, `patch`, ...).
 * @returns {Promise<Object>} `{ previous, next }`
 */
const computeNextVersion = async (name, type = "patch") => {
    if (!BUMP_TYPES.includes(type)) {
        throw new Error(`Invalid version bump: ${type}. Use one of: ${BUMP_TYPES.join(", ")}.`);
    }
    const previous = await latestPublishedVersion(name);
    if (!previous) {
        ui.info("The package is not published yet, using 1.0.0.");
        return { previous, next: "1.0.0" };
    }
    if (Semver.major(previous) === 0) {
        ui.info("There is no 1.x.x release yet, using 1.0.0.");
        return { previous, next: "1.0.0" };
    }
    return { previous, next: Semver.inc(previous, type) };
};

/**
 * bump
 * Bumps the version in package.json (based on the latest npm release),
 * commits and pushes the change.
 *
 * @name bump
 * @function
 * @param {Object} opts An object containing:
 *
 *  - `type` (String): The semver increment: `major`, `minor` or `patch` (default: `"patch"`).
 *  - `currentBranch` (Boolean): Commit on the current branch instead of
 *    creating a new one. By default this is `true` unless the current branch
 *    is the default one (or `master`/`main`/`gh-pages`).
 *  - `branch` (String): The branch to create otherwise (default: `"new-version"`).
 *  - `cwd` (String): The project directory (default: `process.cwd()`).
 *
 * @returns {Promise<Object>} `{ previous, version, branch }`
 */
const bump = async (opts = {}) => {
    const packPath = pp(opts.cwd || process.cwd());
    const pack = rJson(packPath);

    ui.step("Computing the next version");
    const { previous, next } = await computeNextVersion(pack.name, opts.type);
    ui.success(`${ui.c.dim(previous || "unpublished")} → ${ui.c.green(ui.c.bold(next))}`);

    pack.version = next;
    wJson(packPath, pack);
    ui.success("Updated package.json");

    let useCurrent = opts.currentBranch;
    if (typeof useCurrent !== "boolean") {
        useCurrent = !(await git.isProtectedBranch(await git.currentBranch()));
    }

    if (useCurrent) {
        ui.info(`Staying on the current branch.`);
    } else {
        await git.checkoutNew(opts.branch || "new-version");
    }

    await git.commitAll(`:arrow_up: ${next} :tada:`);
    return { previous, version: next, branch: await git.currentBranch() };
};

/**
 * publish
 * Regenerates the docs (with blah), opens a pull request, merges it into the
 * base branch, publishes the package on npm and creates a GitHub release.
 *
 * @name publish
 * @function
 * @param {Object} opts An object containing:
 *
 *  - `token` (String): The GitHub token (defaults to `GITHUB_TOKEN`/`GH_TOKEN`, then `~/.github-config.json`).
 *  - `title` (String): The pull request title (default: `"<pack.name> <pack.version>"`).
 *  - `body` (String): The pull request/release description (required).
 *  - `baseBranch` (String): The base branch (default: the repository default branch).
 *  - `configPath` (String): Path to a json/js file exporting any of these fields.
 *    Values passed directly take precedence over the ones in the file.
 *  - `cwd` (String): The project directory (default: `process.cwd()`).
 *
 * The `title` and `body` are templates: `<pack.*>` and `<repo.*>` are replaced
 * with fields from package.json and the GitHub repository.
 *
 * @returns {Promise<Object>} `{ pack, pullRequest, release }` (`pullRequest` is `null` when already on the base branch).
 */
const publish = async (opts = {}) => {
    let fileConfig = {};
    if (opts.configPath) {
        try {
            fileConfig = require(abs(opts.configPath));
        } catch (e) {
            throw new Error(`Cannot require the configuration file (${opts.configPath}): ${e.message}`);
        }
    }

    const config = ul.merge(mapO(opts, v => v === null ? undefined : v), fileConfig);
    config.token = resolveToken(config.token);
    if (!config.token) {
        throw new Error("A GitHub token is required (--token, GITHUB_TOKEN or ~/.github-config.json).");
    }
    if (!config.body) {
        throw new Error("The pull request description is required.");
    }
    config.title = config.title || "<pack.name> <pack.version>";

    const packPath = pp(config.cwd || process.cwd());
    const repoUrl = findValue(rJson(packPath), "repository.url");
    if (!repoUrl) {
        throw new Error("Cannot find the repository URL in package.json.");
    }
    const parsedUrl = gitUrlParse(repoUrl);
    if (parsedUrl.source !== "github.com") {
        throw new Error("The repository is not hosted on GitHub.");
    }
    const fullName = parsedUrl.full_name;
    const gh = new GitHubClient(config.token);

    ui.step(`Fetching ${ui.c.cyan(fullName)} from GitHub`);
    const repo = await gh.repo(fullName);
    ui.success(`Default branch: ${repo.default_branch}`);

    ui.step("Installing the dependencies");
    await run("npm", ["install", "--omit=dev"]);

    await applyPackyDefaults(packPath);

    ui.step("Generating the documentation (blah)");
    await run(BLAH_PATH, ["-f"]);
    await git.commitAll("Updated docs");

    // Read package.json again: packy may have changed it
    const pack = rJson(packPath);
    const head = await git.currentBranch();
    const base = config.baseBranch || repo.default_branch;
    const fill = v => typeof v === "string" ? barbe(v, ["<", ">"], { pack, repo }) : v;
    const title = fill(config.title);
    const body = fill(config.body);

    let pr = null;
    if (head !== base) {
        ui.step(`Opening a pull request ${ui.c.dim(`"${title}"`)}`);
        pr = await gh.createPullRequest(fullName, { title, body, head, base });
        ui.success(pr.html_url);
        await git.mergeInto(head, base);
    } else {
        ui.info(`Already on ${base}, skipping the pull request.`);
    }

    ui.step(`Publishing ${ui.c.cyan(`${pack.name}@${pack.version}`)} to npm`);
    await runInteractive("npm", ["publish"]);

    ui.step(`Creating the ${ui.c.cyan(pack.version)} GitHub release`);
    const release = await gh.createRelease(fullName, {
        tag_name: pack.version,
        target_commitish: base,
        name: pack.version,
        body
    });
    ui.success(release.html_url);

    if (head !== base) {
        await git.deleteBranch(head);
    }

    return { pack, pullRequest: pr, release };
};

module.exports = { branch, bump, publish, computeNextVersion };
