"use strict";

const GitHub = require("gh.js");
const abs = require("abs").default;
const rJson = require("r-json");

/**
 * Finds a GitHub token: the explicit one, then the `GITHUB_TOKEN`/`GH_TOKEN`
 * environment variables, then `~/.github-config.json` (`{ "token": "..." }`).
 */
const resolveToken = explicit => {
    if (explicit) { return explicit; }
    if (process.env.GITHUB_TOKEN || process.env.GH_TOKEN) {
        return process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
    }
    try {
        return rJson(abs("~/.github-config.json")).token || null;
    } catch (e) {
        return null;
    }
};

/**
 * Minimal promise-based wrapper around `gh.js`.
 */
class GitHubClient {
    constructor(token) {
        this.gh = new GitHub(token);
    }

    request(path, data) {
        return new Promise((resolve, reject) => {
            this.gh.get(path, data ? { data } : {}, (err, res) => {
                if (err) {
                    return reject(err instanceof Error ? err : new Error(`GitHub: ${err}`));
                }
                resolve(res);
            });
        });
    }

    repo(fullName) {
        return this.request(`repos/${fullName}`);
    }

    createPullRequest(fullName, data) {
        return this.request(`repos/${fullName}/pulls`, data);
    }

    createRelease(fullName, data) {
        return this.request(`repos/${fullName}/releases`, data);
    }
}

module.exports = { GitHubClient, resolveToken };
