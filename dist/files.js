import { readdirSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
// The API's limits for one request.
export const MAX_FILES = 500;
const MAX_BYTES = 4 * 1024 * 1024;
export class FilesError extends Error {
}
const WORKFLOW_FILE = /\.ya?ml$/i;
function skipped(name) {
    return name.startsWith(".") || name === "node_modules";
}
// Backslashes are separators on every platform, so a Windows path means the same thing everywhere.
function slashes(path) {
    return path.replaceAll("\\", "/");
}
/**
 * Each path is a file, a folder (searched recursively), or a glob. Globs are expanded here rather than by the
 * shell, so they behave the same on Windows.
 */
export function collectFiles(paths, cwd) {
    if (paths.length === 0) {
        throw new FilesError("Give the workflow files to send: files, folders, or patterns such as belay/**/*.yaml.");
    }
    const found = new Map();
    for (const given of paths) {
        const isPattern = given.includes("*");
        const matched = isPattern ? matchPattern(given, cwd) : named(given, cwd);
        if (matched.length === 0) {
            throw new FilesError(isPattern ? `Nothing matches ${given}: no .yaml or .yml file.` : `${given} has no .yaml or .yml file in it.`);
        }
        for (const absolute of matched)
            found.set(absolute, fromCwd(absolute, cwd));
    }
    const sorted = [...found].sort(([, a], [, b]) => (a < b ? -1 : a > b ? 1 : 0));
    if (sorted.length > MAX_FILES) {
        throw new FilesError(`${sorted.length} workflow files were found; one request takes at most ${MAX_FILES}.`);
    }
    let bytes = 0;
    const files = [];
    for (const [absolute, path] of sorted) {
        let buffer;
        try {
            buffer = readFileSync(absolute);
        }
        catch (error) {
            throw new FilesError(`Could not read ${path}: ${error.message}`);
        }
        bytes += buffer.length;
        if (bytes > MAX_BYTES) {
            throw new FilesError("The workflow files come to more than 4 MB, which is the most one request takes. Send fewer of them.");
        }
        files.push({ path, content: buffer.toString("utf8") });
    }
    return files;
}
function named(given, cwd) {
    const absolute = resolve(cwd, slashes(given));
    let stats;
    try {
        stats = statSync(absolute);
    }
    catch {
        throw new FilesError(`${given} does not exist.`);
    }
    if (stats.isDirectory())
        return walk(absolute);
    if (!WORKFLOW_FILE.test(absolute)) {
        throw new FilesError(`${given} is not a workflow file: its name ends in .yaml or .yml.`);
    }
    return [absolute];
}
// Symlinked files are read, but symlinked folders are not followed, so the walk cannot loop.
function walk(folder) {
    let entries;
    try {
        entries = readdirSync(folder, { withFileTypes: true });
    }
    catch (error) {
        throw new FilesError(`Could not read the folder ${folder}: ${error.message}`);
    }
    const found = [];
    for (const entry of entries) {
        const path = join(folder, entry.name);
        if (entry.isDirectory()) {
            if (!skipped(entry.name))
                found.push(...walk(path));
        }
        else if (WORKFLOW_FILE.test(entry.name) && (entry.isFile() || (entry.isSymbolicLink() && isFile(path)))) {
            found.push(path);
        }
    }
    return found;
}
// The segments before the first `*` name the folder to search. A folder that matches the rest is walked, as it
// would be had the shell expanded the glob to it.
function matchPattern(given, cwd) {
    const segments = slashes(given).split("/");
    const firstWildcard = segments.findIndex((segment) => segment.includes("*"));
    const baseSegments = segments.slice(0, firstWildcard);
    const pattern = patternRegex(segments.slice(firstWildcard).filter((segment) => segment !== ""));
    // An absolute pattern such as "/x/*" starts with an empty segment, which stands for the root.
    const base = resolve(cwd, baseSegments.length === 0 ? "." : baseSegments.join("/") || "/");
    if (!isFolder(base))
        return [];
    const found = [];
    const visit = (folder, prefix) => {
        let entries;
        try {
            entries = readdirSync(folder, { withFileTypes: true });
        }
        catch {
            return;
        }
        for (const entry of entries) {
            // Like a shell, wildcards never match hidden names.
            if (skipped(entry.name))
                continue;
            const path = join(folder, entry.name);
            const name = prefix + entry.name;
            if (entry.isDirectory()) {
                if (pattern.test(name))
                    found.push(...walk(path));
                else
                    visit(path, name + "/");
            }
            else if (pattern.test(name) && WORKFLOW_FILE.test(entry.name) && (entry.isFile() || isFile(path))) {
                found.push(path);
            }
        }
    };
    visit(base, "");
    return found;
}
/** `**` matches any number of folders, including none. `*` matches within one name. */
export function patternRegex(segments) {
    let source = "";
    segments.forEach((segment, i) => {
        const last = i === segments.length - 1;
        if (segment === "**") {
            source += last ? ".*" : "(?:[^/]+/)*";
            return;
        }
        source += segment
            .split("*")
            .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
            .join("[^/]*");
        if (!last)
            source += "/";
    });
    return new RegExp(`^${source}$`);
}
function isFile(path) {
    try {
        return statSync(path).isFile();
    }
    catch {
        return false;
    }
}
function isFolder(path) {
    try {
        return statSync(path).isDirectory();
    }
    catch {
        return false;
    }
}
function fromCwd(absolute, cwd) {
    const path = relative(cwd, absolute);
    return (path === "" ? absolute : path).split(sep).join("/");
}
/** Where `belay pull` may write a path the API sent. Anything that would land outside `out` is refused. */
export function safeTarget(out, path) {
    const normalized = slashes(path);
    if (normalized === "" || isAbsolute(normalized) || /^[a-zA-Z]:/.test(normalized) || normalized.startsWith("/")) {
        return { ok: false, problem: "it is not a path inside the folder" };
    }
    const parts = normalized.split("/");
    if (parts.includes(".."))
        return { ok: false, problem: "it leaves the folder (..)" };
    if (parts.some((part) => part === "" || part === "."))
        return { ok: false, problem: "it is not a plain path" };
    const root = resolve(out);
    const target = resolve(root, ...parts);
    if (!target.startsWith(root + sep))
        return { ok: false, problem: "it leaves the folder" };
    return { ok: true, target };
}
