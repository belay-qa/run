import { randomUUID } from "node:crypto";
import { arr, num, str } from "../api.js";
import { flagList, parseCommand, timeoutMinutes } from "../args.js";
import { buildProblem, detectBuild, mergeBuild, writeGitHubOutputs } from "../ci.js";
import { EXIT, openSession, printJson, showHelp } from "../context.js";
import { Refusal, Stopped, UsageError } from "../errors.js";
import { collectFiles } from "../files.js";
import { fileProblemLines, filesReportLines, unreadableFiles, unreadableFilesProblem } from "../files-report.js";
import { paintFor, plural } from "../format.js";
import { postWithRetry, waitForBatch, waitForRun } from "../wait.js";
import { isWorkflowId, workflowId } from "../workflows.js";
const SELECTORS = ["tag", "folder", "all", "workflow"];
const BUILD_OPTIONS = ["commit", "branch", "link"];
export async function runCommand(args, ctx) {
    const { values, positionals: paths } = parseCommand("run", args, {
        project: { type: "string" },
        environment: { type: "string" },
        tag: { type: "string" },
        folder: { type: "string" },
        all: { type: "boolean" },
        workflow: { type: "string" },
        update: { type: "boolean" },
        "no-wait": { type: "boolean" },
        timeout: { type: "string" },
        json: { type: "boolean" },
        commit: { type: "string" },
        branch: { type: "string" },
        link: { type: "string" },
    });
    if (values.help)
        return showHelp(ctx, "run");
    const selectors = SELECTORS.filter((name) => values[name] !== undefined && values[name] !== false);
    if (paths.length > 0 && selectors.length > 0) {
        const quoted = paths.map((path) => `"${path}"`).join(", ");
        const readAs = paths.length === 1 ? "was read as a path" : "were read as paths";
        throw new UsageError(`Run workflow files or ${flagList(selectors)}, not both. ${quoted} ${readAs} to workflow files.`, "run");
    }
    if (paths.length === 0 && selectors.length === 0) {
        throw new UsageError("Say what to run: --tag, --folder, --all, --workflow, or the paths of workflow files.", "run");
    }
    if (selectors.length > 1)
        throw new UsageError(`Choose one of ${flagList(selectors)}, not several.`, "run");
    const update = values.update === true;
    if (update && paths.length === 0) {
        throw new UsageError("--update saves workflow files: give their paths after the options.", "run");
    }
    const { environment, workflow } = values;
    if (!environment) {
        throw new UsageError("--environment is required: the saved environment to run on, by name or id.", "run");
    }
    const project = values.project ?? "";
    if (project === "" && !(workflow && isWorkflowId(workflow))) {
        throw new UsageError("--project is required: the project, by name or id.", "run");
    }
    const wait = { timeoutMinutes: timeoutMinutes(values.timeout, "run"), owned: true };
    const explicit = {};
    for (const name of BUILD_OPTIONS) {
        const value = values[name];
        if (value === undefined)
            continue;
        const problem = buildProblem(name, value);
        if (problem)
            throw new UsageError(problem, "run");
        explicit[name] = value;
    }
    if (workflow && Object.keys(explicit).length > 0) {
        const given = Object.keys(explicit);
        const them = given.length === 1 ? "it" : "them";
        throw new UsageError(`${flagList(given)} go with a batch; one workflow's run (--workflow) does not record ${them}.`, "run");
    }
    // Read every file before the first request, so a bad path starts nothing.
    const files = paths.length > 0 ? collectFiles(paths, ctx.cwd ?? process.cwd()) : undefined;
    const session = openSession(ctx, "run", values.json === true);
    const noWait = values["no-wait"] === true;
    if (workflow)
        return runWorkflow(session, { project, environment, workflow }, noWait, wait);
    const { tag, folder, all } = values;
    const build = mergeBuild(explicit, detectBuild(ctx.env));
    return runBatch(session, { project, environment, tag, folder, all, files, update, build }, noWait, wait);
}
async function runWorkflow(session, target, noWait, wait) {
    const { api, ctx, out } = session;
    const workflow = await workflowId(api, target.project, target.workflow, "run", ctx.stop);
    const body = { workflow, environment: target.environment };
    const started = await postWithRetry(session, "start", "/runs", body, randomUUID());
    const runId = str(started.runId);
    if (!runId)
        throw new Error("Belay started the run but did not say its id.");
    const url = str(started.url);
    if (noWait) {
        const outputs = { "run-id": runId, "batch-id": str(started.batchId), result: "running", url };
        return startedWithoutWaiting(session, started, `run ${runId}`, outputs);
    }
    out.write(`Started run ${runId}\n`);
    if (url)
        out.write(`Run: ${url}\n`);
    return waitForRun(session, runId, wait);
}
async function runBatch(session, request, noWait, wait) {
    const { out } = session;
    const { project, environment, files } = request;
    let saved;
    if (files) {
        out.write(`Found ${plural(files.length, "workflow file")}.\n`);
        if (request.update)
            saved = await saveFiles(session, project, environment, files);
    }
    const body = { project, environment };
    if (request.tag !== undefined)
        body.tag = request.tag;
    if (request.folder !== undefined)
        body.folder = request.folder;
    if (request.all)
        body.all = true;
    if (files)
        body.files = files;
    Object.assign(body, request.build);
    let started;
    try {
        started = await postWithRetry(session, "start", "/batches", body, randomUUID());
    }
    catch (error) {
        if (saved && !(error instanceof Stopped))
            out.write("The files were saved, but the batch did not start.\n");
        throw unreadableFilesRefusal(error, "nothing was started") ?? error;
    }
    const batchId = str(started.batchId);
    if (!batchId)
        throw new Error("Belay started the batch but did not say its id.");
    const url = str(started.url);
    if (noWait) {
        return startedWithoutWaiting(session, started, `batch ${batchId}`, { "batch-id": batchId, result: "running", url });
    }
    const count = num(started.started);
    const notStarted = arr(started.notStarted).length;
    out.write(`Started batch ${batchId}` +
        (count === undefined ? "" : `: ${plural(count, "workflow")}`) +
        (notStarted > 0 ? `; ${notStarted} could not start` : "") +
        "\n");
    if (url)
        out.write(`Batch: ${url}\n`);
    return waitForBatch(session, batchId, { ...wait, summaryExtra: saved && savedMarkdown(saved) });
}
async function saveFiles(session, project, environment, files) {
    // Check the environment before saving, so a typo cannot leave the files saved and nothing run.
    await requireEnvironment(session, project, environment);
    let saved;
    try {
        saved = await postWithRetry(session, "save", "/workflow-files", { project, files });
    }
    catch (error) {
        throw unreadableFilesRefusal(error, "nothing was saved and nothing was started") ?? error;
    }
    session.out.write(filesReportLines(saved, "save", session.paint).join("\n") + "\n");
    return saved;
}
// Matches the way the API does: by id, or by name ignoring case.
async function requireEnvironment({ api, ctx }, project, environment) {
    const answer = await api.get(`/environments?project=${encodeURIComponent(project)}`, ctx.stop);
    const wanted = environment.trim().toLowerCase();
    const known = arr(answer.environments).some((e) => str(e.environmentId)?.toLowerCase() === wanted || str(e.name)?.toLowerCase() === wanted);
    if (known)
        return;
    throw new Refusal([
        `${project} has no environment "${environment}", so nothing was saved and nothing was started.`,
        `See them with: belay list environments --project ${JSON.stringify(project)}`,
    ]);
}
function unreadableFilesRefusal(error, consequence) {
    const problem = unreadableFilesProblem(error);
    if (!problem)
        return undefined;
    return new Refusal([
        `${unreadableFiles(problem)} could not be read, so ${consequence}:`,
        ...fileProblemLines(problem),
    ]);
}
function savedMarkdown(saved) {
    const items = filesReportLines(saved, "save", paintFor(false, {})).map((line) => line.startsWith(" ") ? `    ${line.trim()}` : `- ${line}`);
    return ["#### Saved from the files", "", ...items, ""].join("\n");
}
function startedWithoutWaiting({ ctx, out, json }, started, what, outputs) {
    if (json)
        printJson(ctx, started);
    out.write(`Started ${what}. Not waiting for it.\n`);
    if (outputs.url)
        out.write(`${outputs.url}\n`);
    writeGitHubOutputs(ctx.env, outputs);
    return EXIT.passed;
}
