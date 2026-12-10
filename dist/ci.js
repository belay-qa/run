import { randomUUID } from "node:crypto";
import { appendFileSync } from "node:fs";
const MAX_LENGTH = { commit: 64, branch: 200, link: 500 };
export function detectBuild(env) {
    const get = (name) => env[name] || undefined;
    if (inGitHubActions(env)) {
        const server = (get("GITHUB_SERVER_URL") ?? "https://github.com").replace(/\/+$/, "");
        const repository = get("GITHUB_REPOSITORY");
        const runId = get("GITHUB_RUN_ID");
        return {
            commit: get("GITHUB_SHA"),
            // On a pull request GITHUB_REF_NAME is "123/merge". GITHUB_HEAD_REF has the branch people know.
            branch: get("GITHUB_HEAD_REF") ?? get("GITHUB_REF_NAME"),
            link: repository && runId ? `${server}/${repository}/actions/runs/${runId}` : undefined,
        };
    }
    if (env.GITLAB_CI === "true") {
        return {
            commit: get("CI_COMMIT_SHA"),
            branch: get("CI_MERGE_REQUEST_SOURCE_BRANCH_NAME") ?? get("CI_COMMIT_REF_NAME"),
            link: get("CI_PIPELINE_URL") ?? get("CI_JOB_URL"),
        };
    }
    return {};
}
export function buildProblem(name, value) {
    if (value.length > MAX_LENGTH[name])
        return `--${name} is longer than ${MAX_LENGTH[name]} characters.`;
    if (name === "link" && !/^https?:\/\/\S+$/i.test(value))
        return "--link must be an http or https address.";
    return undefined;
}
// Explicit options win. A detected value the API would refuse is dropped rather than failing the pipeline.
export function mergeBuild(explicit, detected) {
    const build = {};
    for (const name of ["commit", "branch", "link"]) {
        const found = detected[name];
        const usable = found !== undefined && buildProblem(name, found) === undefined;
        const value = explicit[name] ?? (usable ? found : undefined);
        if (value !== undefined)
            build[name] = value;
    }
    return build;
}
export function inGitHubActions(env) {
    return env.GITHUB_ACTIONS === "true";
}
export function writeGitHubOutputs(env, outputs) {
    const file = env.GITHUB_OUTPUT;
    if (!inGitHubActions(env) || !file)
        return;
    let text = "";
    for (const [name, value] of Object.entries(outputs)) {
        if (value === undefined)
            continue;
        // The heredoc form with a random delimiter, so a value with newlines cannot inject another output.
        const delimiter = `ghadelimiter_${randomUUID()}`;
        text += `${name}<<${delimiter}\n${value}\n${delimiter}\n`;
    }
    if (text)
        appendFileSync(file, text, "utf8");
}
export function writeGitHubSummary(env, markdown) {
    const file = env.GITHUB_STEP_SUMMARY;
    if (!inGitHubActions(env) || !file)
        return;
    appendFileSync(file, markdown.endsWith("\n") ? markdown : markdown + "\n", "utf8");
}
