"use strict";

const ui = require("./ui");
const { run } = require("./exec");

const NEVER_WORK_ON = ["master", "main", "gh-pages"];

const git = (args, opts) => run("git", args, opts);

/**
 * Returns the name of the currently checked out branch.
 */
const currentBranch = async () => {
    const { stdout } = await git(["rev-parse", "--abbrev-ref", "HEAD"], { quiet: true });
    return stdout;
};

/**
 * Returns the default branch of the `origin` remote, if git knows it.
 */
const remoteDefaultBranch = async () => {
    const { code, stdout } = await git(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"], { quiet: true, allowFail: true });
    return code === 0 ? stdout.replace(/^origin\//, "") : null;
};

/**
 * Checks if the branch is one we should not commit work-in-progress to
 * (the remote default branch, master, main or gh-pages).
 */
const isProtectedBranch = async branch => {
    const def = await remoteDefaultBranch();
    return branch === def || NEVER_WORK_ON.includes(branch);
};

/**
 * Switches to a branch, creating it if it does not exist yet. Uncommitted
 * changes are carried over. An existing branch is never reset.
 */
const checkoutNew = async branch => {
    ui.step(`Switching to the ${ui.c.cyan(branch)} branch`);
    const { code } = await git(["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`], { quiet: true, allowFail: true });
    await git(code === 0 ? ["checkout", branch] : ["checkout", "-b", branch]);
};

const hasChanges = async () => {
    const { stdout } = await git(["status", "--porcelain"], { quiet: true });
    return stdout.length > 0;
};

const push = async branch => {
    ui.step(`Pushing ${ui.c.cyan(branch)} to GitHub`);
    await git(["push", "-u", "origin", branch]);
};

/**
 * Stages everything, commits (when there is something to commit) and pushes
 * the current branch.
 */
const commitAll = async message => {
    ui.step(`Committing ${ui.c.dim(`"${message}"`)}`);
    if (await hasChanges()) {
        await git(["add", "-A", "."]);
        await git(["commit", "-m", message]);
    } else {
        ui.info("Nothing to commit.");
    }
    await push(await currentBranch());
};

/**
 * Merges `head` into `base`, after updating `base` from GitHub, and pushes it.
 */
const mergeInto = async (head, base) => {
    ui.step(`Merging ${ui.c.cyan(head)} → ${ui.c.cyan(base)}`);
    await git(["checkout", base]);
    await git(["pull", "origin", base]);
    await git(["merge", head]);
    await push(base);
};

/**
 * Deletes a branch locally and on GitHub.
 */
const deleteBranch = async branch => {
    ui.step(`Cleaning up the ${ui.c.cyan(branch)} branch`);
    await git(["branch", "-d", branch]);
    const { code } = await git(["push", "origin", "--delete", branch], { allowFail: true });
    if (code !== 0) { ui.warn(`Could not delete ${branch} on GitHub (already deleted?).`); }
};

module.exports = {
    currentBranch,
    isProtectedBranch,
    checkoutNew,
    commitAll,
    mergeInto,
    deleteBranch
};
