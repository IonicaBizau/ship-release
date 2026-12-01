"use strict";

// Must be loaded first: it sandboxes HOME/PATH and stubs gh.js and pkg.json
const h = require("./helpers");

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const tester = require("tester");

const ui = require("../lib/ui");
const shipRelease = require("../lib");
const { run } = require("../lib/exec");
const { resolveToken } = require("../lib/github");

const CLI = path.join(__dirname, "..", "bin", "ship-release.js");

// tester only logs failures: make them fail the process too
const logIt = tester.loggers.it;
tester.loggers.it = (err, ...args) => {
    if (err) { process.exitCode = 1; }
    return logIt(err, ...args);
};

ui.silent = true;

const cli = (args, cwd) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: "utf8" });

const main = async () => {

    await tester.describe("computeNextVersion", async t => {
        const pkg = "some-package";

        await t.it("uses 1.0.0 for unpublished packages", async () => {
            t.expect(await shipRelease.computeNextVersion(pkg, "patch")).toEqual({ previous: null, next: "1.0.0" });
        });

        await t.it("uses 1.0.0 when the published version is 0.x.x", async () => {
            h.registry.versions[pkg] = "0.5.2";
            t.expect(await shipRelease.computeNextVersion(pkg, "major")).toEqual({ previous: "0.5.2", next: "1.0.0" });
        });

        await t.it("bumps from the latest published version", async () => {
            h.registry.versions[pkg] = "2.3.4";
            t.expect((await shipRelease.computeNextVersion(pkg, "patch")).next).toBe("2.3.5");
            t.expect((await shipRelease.computeNextVersion(pkg, "minor")).next).toBe("2.4.0");
            t.expect((await shipRelease.computeNextVersion(pkg, "major")).next).toBe("3.0.0");
        });

        await t.it("defaults to a patch bump", async () => {
            t.expect((await shipRelease.computeNextVersion(pkg)).next).toBe("2.3.5");
        });

        await t.it("rejects invalid bump types", async () => {
            await t.expect(shipRelease.computeNextVersion(pkg, "huge")).rejects.toThrow("Invalid version bump: huge");
        });

        await t.it("does not fall back to 1.0.0 on registry errors", async () => {
            h.registry.error = new Error("getaddrinfo ENOTFOUND registry.npmjs.org");
            await t.expect(shipRelease.computeNextVersion(pkg, "patch")).rejects.toThrow("ENOTFOUND");
            h.registry.error = null;
        });
    });

    await tester.describe("resolveToken", async t => {
        await t.it("returns null when there is no token anywhere", async () => {
            t.expect(resolveToken()).toBe(null);
        });

        await t.it("prefers the explicit token", async () => {
            process.env.GITHUB_TOKEN = "env-token";
            t.expect(resolveToken("explicit")).toBe("explicit");
        });

        await t.it("reads GITHUB_TOKEN and GH_TOKEN", async () => {
            t.expect(resolveToken()).toBe("env-token");
            delete process.env.GITHUB_TOKEN;
            process.env.GH_TOKEN = "gh-token";
            t.expect(resolveToken()).toBe("gh-token");
            delete process.env.GH_TOKEN;
        });

        await t.it("reads ~/.github-config.json", async () => {
            h.writeJson(path.join(h.HOME, ".github-config.json"), { token: "file-token" });
            t.expect(resolveToken()).toBe("file-token");
        });
    });

    await tester.describe("exec.run", async t => {
        await t.it("resolves with the trimmed output", async () => {
            const res = await run(process.execPath, ["-e", "console.log(' hi ')"], { quiet: true });
            t.expect(res.code).toBe(0);
            t.expect(res.stdout).toBe("hi");
        });

        await t.it("rejects when the command fails", async () => {
            await t.expect(run(process.execPath, ["-e", "process.exit(3)"], { quiet: true })).rejects.toThrow("exited with code 3");
        });

        await t.it("resolves failed commands with allowFail", async () => {
            const res = await run(process.execPath, ["-e", "process.exit(3)"], { quiet: true, allowFail: true });
            t.expect(res.code).toBe(3);
        });
    });

    await tester.describe("branch", async t => {
        await t.it("creates the branch, commits and pushes", async () => {
            const repo = h.createRepo();
            repo.write("a.txt", "a");
            t.expect(await shipRelease.branch({ name: "feature", message: "Add a" })).toEqual({ branch: "feature" });
            t.expect(repo.git("branch", "--show-current")).toBe("feature");
            t.expect(repo.remoteGit("log", "-1", "--format=%s", "feature")).toBe("Add a");
            t.expect(repo.git("status", "--porcelain")).toBe("");
        });

        await t.it("uses the defaults", async () => {
            const repo = h.createRepo();
            repo.write("a.txt", "a");
            await shipRelease.branch();
            t.expect(repo.remoteGit("log", "-1", "--format=%s", "new-version")).toBe("Working on the new version.");
        });

        await t.it("does not reset an existing branch", async () => {
            const repo = h.createRepo();
            repo.write("a.txt", "a");
            await shipRelease.branch({ name: "feature", message: "Add a" });
            repo.git("checkout", "-q", "master");
            repo.write("b.txt", "b");
            await shipRelease.branch({ name: "feature", message: "Add b" });
            t.expect(repo.git("log", "--format=%s", "feature").split("\n")).toEqual(["Add b", "Add a", "init"]);
        });

        await t.it("succeeds when there is nothing to commit", async () => {
            const repo = h.createRepo();
            await shipRelease.branch({ name: "empty" });
            t.expect(repo.remoteGit("log", "-1", "--format=%s", "empty")).toBe("init");
        });
    });

    await tester.describe("bump", async t => {
        await t.it("creates the new-version branch when on master", async () => {
            const repo = h.createRepo();
            const res = await shipRelease.bump();
            t.expect(res).toEqual({ previous: null, version: "1.0.0", branch: "new-version" });
            t.expect(repo.pack().version).toBe("1.0.0");
            t.expect(repo.remoteGit("log", "-1", "--format=%s", "new-version")).toBe(":arrow_up: 1.0.0 :tada:");
            t.expect(repo.remoteGit("log", "-1", "--format=%s", "master")).toBe("init");
        });

        await t.it("stays on a feature branch", async () => {
            const repo = h.createRepo();
            h.registry.versions[repo.pack().name] = "2.3.4";
            repo.git("checkout", "-q", "-b", "feature");
            const res = await shipRelease.bump({ type: "minor" });
            t.expect(res).toEqual({ previous: "2.3.4", version: "2.4.0", branch: "feature" });
            t.expect(repo.remoteGit("log", "-1", "--format=%s", "feature")).toBe(":arrow_up: 2.4.0 :tada:");
        });

        await t.it("creates a branch when currentBranch is false", async () => {
            const repo = h.createRepo();
            repo.git("checkout", "-q", "-b", "feature");
            const res = await shipRelease.bump({ currentBranch: false, branch: "release" });
            t.expect(res.branch).toBe("release");
            t.expect(repo.git("branch", "--show-current")).toBe("release");
        });

        await t.it("stays on master when currentBranch is true", async () => {
            const repo = h.createRepo();
            const res = await shipRelease.bump({ currentBranch: true });
            t.expect(res.branch).toBe("master");
            t.expect(repo.remoteGit("log", "-1", "--format=%s", "master")).toBe(":arrow_up: 1.0.0 :tada:");
        });

        await t.it("treats the remote default branch as protected", async () => {
            const repo = h.createRepo();
            repo.git("checkout", "-q", "-b", "develop");
            repo.git("push", "-q", "-u", "origin", "develop");
            repo.git("remote", "set-head", "origin", "develop");
            t.expect((await shipRelease.bump()).branch).toBe("new-version");
        });

        await t.it("leaves package.json untouched on errors", async () => {
            const repo = h.createRepo();
            const before = repo.pack();
            await t.expect(shipRelease.bump({ type: "nope" })).rejects.toThrow("Invalid version bump");
            h.registry.error = new Error("ECONNRESET");
            await t.expect(shipRelease.bump()).rejects.toThrow("ECONNRESET");
            h.registry.error = null;
            t.expect(repo.pack()).toEqual(before);
            t.expect(repo.git("status", "--porcelain")).toBe("");
        });
    });

    await tester.describe("publish (validation)", async t => {
        await t.it("requires a description", async () => {
            h.createRepo();
            await t.expect(shipRelease.publish({ token: "x" })).rejects.toThrow("description is required");
        });

        await t.it("requires a token", async () => {
            fs.unlinkSync(path.join(h.HOME, ".github-config.json"));
            await t.expect(shipRelease.publish({ body: "x" })).rejects.toThrow("GitHub token is required");
        });

        await t.it("requires the repository url", async () => {
            h.createRepo({ repository: undefined });
            await t.expect(shipRelease.publish({ token: "x", body: "x" })).rejects.toThrow("Cannot find the repository URL");
        });

        await t.it("requires a GitHub repository", async () => {
            h.createRepo({ repository: { url: "git@gitlab.com:someone/x.git" } });
            await t.expect(shipRelease.publish({ token: "x", body: "x" })).rejects.toThrow("not hosted on GitHub");
        });

        await t.it("reports a missing config file", async () => {
            await t.expect(shipRelease.publish({ configPath: "nope.json" })).rejects.toThrow("Cannot require the configuration file");
        });
    });

    await tester.describe("publish", async t => {
        await t.it("opens a PR, merges it, publishes on npm and creates a release", async () => {
            const repo = h.createRepo({ version: "1.2.3" });
            h.github.reset();
            h.resetNpmLog();
            h.writeJson(path.join(h.HOME, ".packy.json"), { author: "Packy Default" });

            repo.git("checkout", "-q", "-b", "feature");
            repo.write("feature.txt", "x");
            repo.git("add", "-A");
            repo.git("commit", "-q", "-m", "Add feature");

            const res = await shipRelease.publish({ token: "tok", body: "Notes for <pack.name>@<pack.version>" });
            const name = repo.pack().name;
            const body = `Notes for ${name}@1.2.3`;

            // GitHub calls
            t.expect(h.github.calls.map(c => c.url)).toEqual([
                "repos/someone/test-pkg",
                "repos/someone/test-pkg/pulls",
                "repos/someone/test-pkg/releases"
            ]);
            t.expect(h.github.calls.every(c => c.token === "tok")).toBe(true);
            t.expect(h.github.calls[1].data).toEqual({ title: `${name} 1.2.3`, body, head: "feature", base: "master" });
            t.expect(h.github.calls[2].data).toEqual({ tag_name: "1.2.3", target_commitish: "master", name: "1.2.3", body });

            // npm
            t.expect(h.npmCalls()).toEqual(["install --omit=dev", "publish"]);

            // packy + blah
            t.expect(repo.pack().author).toBe("Packy Default");
            t.expect(fs.readFileSync(path.join(repo.work, "DOCUMENTATION.md"), "utf8")).toContain("hello");

            // git: merged and pushed, feature branch removed everywhere
            const masterLog = repo.remoteGit("log", "--format=%s", "master").split("\n");
            t.expect(masterLog.slice(0, 2)).toEqual(["Updated docs", "Add feature"]);
            t.expect(repo.git("branch", "--show-current")).toBe("master");
            t.expect(repo.git("branch", "--list", "feature")).toBe("");
            t.expect(repo.remoteGit("branch", "--list", "feature")).toBe("");

            t.expect(res.pullRequest.html_url).toBe("https://github.com/x/pr/1");
            t.expect(res.release.html_url).toBe("https://github.com/x/releases/1");

            fs.unlinkSync(path.join(h.HOME, ".packy.json"));
        });

        await t.it("skips the PR when already on the base branch", async () => {
            const repo = h.createRepo({ version: "2.0.0" });
            h.github.reset();
            h.resetNpmLog();
            const res = await shipRelease.publish({ token: "tok", body: "Notes" });
            t.expect(h.github.calls.map(c => c.url)).toEqual(["repos/someone/test-pkg", "repos/someone/test-pkg/releases"]);
            t.expect(res.pullRequest).toBe(null);
            t.expect(h.npmCalls()).toEqual(["install --omit=dev", "publish"]);
            t.expect(repo.remoteGit("log", "-1", "--format=%s", "master")).toBe("Updated docs");
        });

        await t.it("uses the config file, with explicit options taking precedence", async () => {
            const repo = h.createRepo({ version: "3.0.0" });
            h.github.reset();
            const configPath = path.join(repo.work, "..", "ship.json");
            h.writeJson(configPath, { token: "file-tok", body: "File body", baseBranch: "master" });
            await shipRelease.publish({ configPath, body: "Explicit body" });
            const release = h.github.calls.find(c => /releases$/.test(c.url));
            t.expect(release.token).toBe("file-tok");
            t.expect(release.data.body).toBe("Explicit body");
        });

        await t.it("uses the given base branch", async () => {
            const repo = h.createRepo({ version: "4.0.0" });
            h.github.reset();
            repo.git("checkout", "-q", "-b", "stable");
            repo.git("push", "-q", "-u", "origin", "stable");
            repo.git("checkout", "-q", "-b", "fix");
            repo.write("fix.txt", "x");
            repo.git("add", "-A");
            repo.git("commit", "-q", "-m", "Fix");
            await shipRelease.publish({ token: "tok", body: "Fix", baseBranch: "stable", title: "Custom <repo.default_branch>" });
            const pr = h.github.calls.find(c => /pulls$/.test(c.url));
            t.expect(pr.data.base).toBe("stable");
            t.expect(pr.data.title).toBe("Custom master");
            t.expect(repo.remoteGit("log", "--format=%s", "stable")).toContain("Fix");
            t.expect(repo.remoteGit("log", "-1", "--format=%s", "master")).toBe("init");
        });
    });

    await tester.describe("CLI", async t => {
        const repo = h.createRepo();

        await t.it("shows the help", async () => {
            const res = cli(["--help"], repo.work);
            t.expect(res.status).toBe(0);
            t.expect(res.stdout).toContain("publish");
            t.expect(res.stdout).toContain("bump");
        });

        await t.it("prints the header and the error, exiting with 1", async () => {
            const res = cli(["bump", "-V", "nope"], repo.work);
            t.expect(res.status).toBe(1);
            t.expect(res.stdout).toContain(`ship-release bump  ${repo.pack().name}@0.0.0`);
            t.expect(res.stdout).toContain("✖ Failed");
            t.expect(res.stdout).toContain("Invalid version bump: nope");
        });

        await t.it("prints a summary on success", async () => {
            repo.write("a.txt", "a");
            const res = cli(["branch", "-n", "cli-branch", "-m", "From CLI"], repo.work);
            t.expect(res.status).toBe(0);
            t.expect(res.stdout).toMatch(/1 › Switching to the cli-branch branch/);
            t.expect(res.stdout).toContain("$ git commit -m \"From CLI\"");
            t.expect(res.stdout).toMatch(/✔ Done in .+\n\s+Branch\s+cli-branch/);
            t.expect(repo.remoteGit("log", "-1", "--format=%s", "cli-branch")).toBe("From CLI");
        });
    });
};

main().catch(err => {
    console.error(err);
    process.exitCode = 1;
}).finally(h.cleanup);
