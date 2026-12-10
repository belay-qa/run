import { arr, isTransient, num, obj, resourcePath, retryDelay, str } from "./api.js";
import { inGitHubActions, writeGitHubOutputs, writeGitHubSummary } from "./ci.js";
import { EXIT, printJson } from "./context.js";
import { Stopped } from "./errors.js";
import { INTERRUPTED_LINE, batchSummary, interruptedWords, plural, runSummary, sentence, workflowLines, } from "./format.js";
import { batchMarkdown, runMarkdown } from "./summary.js";
/** Resolves true after `ms`, or false as soon as `stop` aborts. */
function sleep(ms, stop) {
    return new Promise((resolve) => {
        if (stop?.aborted)
            return resolve(false);
        const timer = setTimeout(() => {
            stop?.removeEventListener("abort", onAbort);
            resolve(true);
        }, ms);
        const onAbort = () => {
            clearTimeout(timer);
            resolve(false);
        };
        stop?.addEventListener("abort", onAbort, { once: true });
    });
}
function seconds(ms) {
    return `${Math.max(1, Math.round(ms / 1000))}s`;
}
const REQUEST_WORDS = {
    start: {
        failed: "Could not start",
        retry: " with the same request, so it cannot start twice",
        stopped: "Stopped before Belay answered the start.",
    },
    save: {
        failed: "Could not save the files",
        retry: "; saving the same files again changes nothing",
        stopped: "Stopped before Belay answered the save; the files may have been saved.",
    },
    check: {
        failed: "Could not check the files",
        retry: "",
        stopped: "Stopped before Belay answered the check.",
    },
};
/**
 * Retrying is safe for all three requests: a start repeats its Idempotency-Key, saving the same files twice
 * changes nothing, and a check changes nothing at all.
 */
export async function postWithRetry({ api, ctx, out }, request, path, body, idempotencyKey) {
    const words = REQUEST_WORDS[request];
    const attempts = ctx.maxAttempts ?? 5;
    let backoff = ctx.retryBaseMs ?? 1000;
    const stopped = () => {
        out.write(words.stopped + "\n");
        return new Stopped();
    };
    for (let attempt = 1;; attempt++) {
        try {
            return await api.post(path, { body, idempotencyKey, signal: ctx.stop });
        }
        catch (error) {
            if (ctx.stop?.aborted)
                throw stopped();
            if (!isTransient(error) || attempt >= attempts)
                throw error;
            const wait = retryDelay(error, backoff);
            const reason = sentence(error.message);
            out.write(`${words.failed}: ${reason} Trying again in ${seconds(wait)}${words.retry}.\n`);
            if (!(await sleep(wait, ctx.stop)))
                throw stopped();
            backoff *= 2;
        }
    }
}
async function poll({ api, ctx, out }, kind, id, deadline, finished, onRead) {
    let latest;
    let failing = false;
    for (;;) {
        if (ctx.stop?.aborted)
            return { ending: "stopped", latest };
        try {
            latest = await api.get(resourcePath(kind, id), ctx.stop);
            if (failing)
                out.write("Reached Belay again.\n");
            failing = false;
            onRead?.(latest);
            if (finished(latest))
                return { ending: "done", latest };
        }
        catch (error) {
            if (ctx.stop?.aborted)
                return { ending: "stopped", latest };
            if (!isTransient(error))
                throw error;
            if (!failing) {
                const reason = sentence(error.message);
                out.write(`Could not read the ${kind}: ${reason} Trying again; the ${kind} is not affected.\n`);
            }
            failing = true;
        }
        const left = deadline - Date.now();
        if (left <= 0)
            return { ending: "timeout", latest };
        if (!(await sleep(Math.min(ctx.pollMs ?? 3000, left), ctx.stop)))
            return { ending: "stopped", latest };
    }
}
/** Prints each workflow once, when it finishes. A rerun is a new run, so its workflow prints again. */
function workflowPrinter(out, paint) {
    const printed = new Set();
    const keyOf = (entry) => str(entry.runId) ? `run:${str(entry.runId)}` : `workflow:${str(entry.workflowId) ?? str(entry.workflow) ?? ""}`;
    return (batch) => {
        const workflows = arr(batch.workflows);
        const total = num(obj(batch.counts)?.workflows) ?? workflows.length;
        const done = workflows.filter((w) => str(w.notStarted) || str(w.status) === "finished");
        const fresh = done.filter((w) => !printed.has(keyOf(w)));
        let position = done.length - fresh.length;
        for (const entry of fresh) {
            printed.add(keyOf(entry));
            position += 1;
            out.write(workflowLines(entry, position, total, paint).join("\n") + "\n");
        }
    };
}
function countsOf(batch) {
    const workflows = arr(batch.workflows);
    const counts = {
        workflows: workflows.length,
        passed: 0,
        notPassed: 0,
        notStarted: 0,
        cancelled: 0,
        interrupted: 0,
        unfinished: 0,
    };
    for (const w of workflows) {
        const outcome = str(w.outcome);
        if (str(w.notStarted))
            counts.notStarted += 1;
        else if (str(w.status) !== "finished")
            counts.unfinished += 1;
        else if (outcome === "passed")
            counts.passed += 1;
        else if (outcome === "interrupted")
            counts.interrupted += 1;
        else if (outcome === "cancelled")
            counts.cancelled += 1;
        else
            counts.notPassed += 1;
    }
    const sent = obj(batch.counts) ?? {};
    for (const key of Object.keys(counts))
        counts[key] = num(sent[key]) ?? counts[key];
    return counts;
}
function onlyInterrupted(batch) {
    const result = str(batch.result);
    if (result === "passed" || result === "failed" || result === "running")
        return false;
    const c = countsOf(batch);
    return c.interrupted > 0 && c.notPassed + c.notStarted + c.cancelled + c.unfinished === 0;
}
function batchExit(batch) {
    if (str(batch.result) === "passed")
        return EXIT.passed;
    return onlyInterrupted(batch) ? EXIT.couldNotFinish : EXIT.failed;
}
function runExit(run) {
    const outcome = str(run.outcome);
    if (outcome === "passed")
        return EXIT.passed;
    return outcome === "interrupted" ? EXIT.couldNotFinish : EXIT.failed;
}
export async function waitForBatch(session, batchId, options) {
    const { out, paint } = session;
    const { timeoutMinutes, owned, summaryExtra } = options;
    const deadline = Date.now() + timeoutMinutes * 60_000;
    const print = workflowPrinter(out, paint);
    const finished = (batch) => str(batch.result) !== undefined && str(batch.result) !== "running";
    const markdown = (batch, note) => batchMarkdown(batch, note) + (summaryExtra ? `\n${summaryExtra}` : "");
    let polled = await poll(session, "batch", batchId, deadline, finished, print);
    let note;
    if (polled.ending === "done" && polled.latest && owned && onlyInterrupted(polled.latest)) {
        const n = countsOf(polled.latest).interrupted;
        out.write(n === 1
            ? "One run was interrupted before it could finish. Running it again, once.\n"
            : `${n} runs were interrupted before they could finish. Running them again, once.\n`);
        note = await rerunInterrupted(session, batchId);
        if (note === undefined)
            polled = await poll(session, "batch", batchId, deadline, finished, print);
    }
    const latest = polled.latest ?? { batchId };
    const url = str(latest.url);
    if (polled.ending === "stopped") {
        const message = owned
            ? await cancelOnStop(session, "batch", batchId)
            : "Stopped waiting. The batch was not cancelled.";
        const outputs = { "batch-id": batchId, result: str(latest.result) ?? "running", url };
        publish(session, latest, markdown(latest, message), outputs);
        return EXIT.couldNotRun;
    }
    if (polled.ending === "timeout") {
        const timedOut = `Timed out after ${plural(timeoutMinutes, "minute")}.`;
        out.write(`${timedOut} The batch is still running; it was not cancelled.\n`);
        if (url)
            out.write(`Batch: ${url}\n`);
        const outputs = { "batch-id": batchId, result: "running", url };
        publish(session, latest, markdown(latest, `${timedOut} The batch is still running.`), outputs);
        return EXIT.couldNotRun;
    }
    out.write("\n" + batchSummary(latest, paint).join("\n") + "\n");
    const code = batchExit(latest);
    if (code === EXIT.couldNotFinish) {
        const n = countsOf(latest).interrupted;
        const again = n === 1
            ? "It was run again once and was interrupted again."
            : "They were run again once and were interrupted again.";
        const detail = note ?? (owned ? again : undefined);
        note = interruptedWords(n) + (detail ? ` ${detail}` : "");
        out.write(note + "\n");
    }
    publish(session, latest, markdown(latest, note), { "batch-id": batchId, result: str(latest.result), url });
    return code;
}
/** Returns why the interrupted runs were not started again, or undefined if they were. */
async function rerunInterrupted({ api, ctx, out }, batchId) {
    const attempts = ctx.maxAttempts ?? 5;
    let backoff = ctx.retryBaseMs ?? 1000;
    let retried = false;
    for (let attempt = 1;; attempt++) {
        try {
            const answer = await api.post(`${resourcePath("batch", batchId)}/rerun-interrupted`, { signal: ctx.stop });
            return num(answer.started) === 0 ? "Belay started none of them again." : undefined;
        }
        catch (error) {
            // On a stop, the next poll notices and cancels the batch.
            if (ctx.stop?.aborted)
                return undefined;
            // A refusal on a retry most likely means the first request got through and the reply was lost.
            if (retried && !isTransient(error))
                return undefined;
            if (!isTransient(error) || attempt >= attempts) {
                const message = `They could not be run again: ${error.message}`;
                out.write(message + "\n");
                return message;
            }
            retried = true;
            const wait = retryDelay(error, backoff);
            const reason = sentence(error.message);
            out.write(`Could not ask Belay to run them again: ${reason} Trying again in ${seconds(wait)}.\n`);
            if (!(await sleep(wait, ctx.stop)))
                return undefined;
            backoff *= 2;
        }
    }
}
export async function waitForRun(session, runId, options) {
    const { out, paint } = session;
    const { timeoutMinutes, owned } = options;
    const deadline = Date.now() + timeoutMinutes * 60_000;
    const polled = await poll(session, "run", runId, deadline, (run) => str(run.status) === "finished");
    const latest = polled.latest ?? { runId };
    const url = str(latest.url);
    const outputs = (result = str(latest.outcome) ?? str(latest.status)) => ({
        "run-id": runId,
        "batch-id": str(latest.batchId),
        result,
        url,
    });
    if (polled.ending === "stopped") {
        const message = owned ? await cancelOnStop(session, "run", runId) : "Stopped waiting. The run was not cancelled.";
        publish(session, latest, runMarkdown(latest, message), outputs());
        return EXIT.couldNotRun;
    }
    if (polled.ending === "timeout") {
        const timedOut = `Timed out after ${plural(timeoutMinutes, "minute")}.`;
        out.write(`${timedOut} The run is still going; it was not cancelled.\n`);
        if (url)
            out.write(`Run: ${url}\n`);
        publish(session, latest, runMarkdown(latest, `${timedOut} The run is still going.`), outputs("running"));
        return EXIT.couldNotRun;
    }
    out.write(runSummary(latest, paint).join("\n") + "\n");
    const code = runExit(latest);
    let note;
    if (code === EXIT.couldNotFinish) {
        note = `${INTERRUPTED_LINE} It doesn’t count against your plan’s runs. Run it again.`;
        out.write(note + "\n");
    }
    publish(session, latest, runMarkdown(latest, note), outputs());
    return code;
}
async function cancelOnStop({ api, out }, kind, id) {
    out.write(`Stopping: cancelling ${kind} ${id}.\n`);
    let message;
    try {
        // No stop signal here: it has already fired, and this request still has to go out.
        message = cancelWords(kind, id, await api.post(`${resourcePath(kind, id)}/cancel`));
    }
    catch (error) {
        message = `Could not cancel ${kind} ${id}: ${error.message} It may still be running.`;
    }
    out.write(message + "\n");
    return message;
}
export function cancelWords(kind, id, answer) {
    if (kind === "run") {
        if (answer.cancelled === true)
            return `Cancelled run ${id} before it started.`;
        if (answer.cancelRequested === true) {
            return `Asked run ${id} to stop: the step it is on finishes, and the steps after it are not run.`;
        }
        return `Run ${id} had already finished; nothing was cancelled.`;
    }
    const queued = num(answer.cancelledQueued) ?? 0;
    const running = num(answer.cancelRequested) ?? 0;
    if (queued === 0 && running === 0)
        return `Batch ${id} had no runs left to cancel.`;
    const parts = [];
    if (queued > 0)
        parts.push(`${plural(queued, "queued run")} cancelled`);
    if (running > 0) {
        const step = running === 1 ? "the step it is on" : "the step they are on";
        parts.push(`${plural(running, "running run")} asked to stop after ${step}`);
    }
    return `Cancelled batch ${id}: ${parts.join(", ")}.`;
}
function publish({ ctx, json }, latest, markdown, outputs) {
    if (json)
        printJson(ctx, latest);
    if (!inGitHubActions(ctx.env))
        return;
    try {
        writeGitHubSummary(ctx.env, markdown);
        writeGitHubOutputs(ctx.env, outputs);
    }
    catch (error) {
        ctx.stderr.write(`belay: could not write the GitHub job summary or outputs: ${error.message}\n`);
    }
}
