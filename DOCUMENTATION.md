## Documentation

You can see below the API reference of this module.

### `branch(opts)` <sup><small><kbd>function</kbd></small></sup>

Creates (or resets) a branch, commits all the changes and pushes it.

#### Params
- **Object** `opts`: An object containing:

 - `name` (String): The branch name (default: `"new-version"`).
 - `message` (String): The commit message (default: `"Working on the new version."`).

#### Return
- **Promise\<Object>** `{ branch }`

### `computeNextVersion(name, type)` <sup><small><kbd>function</kbd></small></sup>

Computes the next version of a package based on its latest npm release. Packages which were never published, or are still on `0.x.x`, get `1.0.0`.

#### Params
- **String** `name`: The package name.
- **String** `type`: The semver increment (`major`, `minor`, `patch`, ...).

#### Return
- **Promise\<Object>** `{ previous, next }`

### `bump(opts)` <sup><small><kbd>function</kbd></small></sup>

Bumps the version in package.json (based on the latest npm release), commits and pushes the change.

#### Params
- **Object** `opts`: An object containing:

 - `type` (String): The semver increment: `major`, `minor` or `patch` (default: `"patch"`).
 - `currentBranch` (Boolean): Commit on the current branch instead of creating a new one. By default this is `true` unless the current branch is the default one (or `master`/`main`/`gh-pages`).
 - `branch` (String): The branch to create otherwise (default: `"new-version"`).
 - `cwd` (String): The project directory (default: `process.cwd()`).

#### Return
- **Promise\<Object>** `{ previous, version, branch }`

### `publish(opts)` <sup><small><kbd>function</kbd></small></sup>

Regenerates the docs (with blah), opens a pull request, merges it into the base branch, publishes the package on npm and creates a GitHub release.

#### Params
- **Object** `opts`: An object containing:

 - `token` (String): The GitHub token (defaults to `GITHUB_TOKEN`/`GH_TOKEN`, then `~/.github-config.json`).
 - `title` (String): The pull request title (default: `"<pack.name> <pack.version>"`).
 - `body` (String): The pull request/release description (required).
 - `baseBranch` (String): The base branch (default: the repository default branch).
 - `configPath` (String): Path to a json/js file exporting any of these fields. Values passed directly take precedence over the ones in the file.
 - `cwd` (String): The project directory (default: `process.cwd()`).

The `title` and `body` are templates: `<pack.*>` and `<repo.*>` are replaced with fields from package.json and the GitHub repository.

#### Return
- **Promise\<Object>** `{ pack, pullRequest, release }` (`pullRequest` is `null` when already on the base branch).

### `header()` <sup><small><kbd>method</kbd></small></sup>

Prints the command header, e.g. `🚢 ship-release publish  my-pkg@1.2.3`.

### `step()` <sup><small><kbd>method</kbd></small></sup>

Starts a new numbered step.

### `command()` <sup><small><kbd>method</kbd></small></sup>

Prints a command that is about to run.

### `outputWriter()` <sup><small><kbd>method</kbd></small></sup>

Returns a stream-like writer printing subprocess output indented and dimmed.

### `done()` <sup><small><kbd>method</kbd></small></sup>

Prints the final summary: a list of `[label, value]` pairs.

### `error()` <sup><small><kbd>method</kbd></small></sup>

Prints an error (with the stack trace when DEBUG is set).

### GitHubClient <sup><small><kbd>class</kbd></small></sup>

Minimal promise-based wrapper around `gh.js`.

