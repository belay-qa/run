import { arr, num, obj, str } from "./api.js";
const identity = (text) => text;
const plain = { good: identity, bad: identity, warn: identity, dim: identity, bold: identity };
const ansi = (open, close) => (text) => `\u001b[${open}m${text}\u001b[${close}m`;
const coloured = {
    good: ansi(32, 39),
    bad: ansi(31, 39),
    warn: ansi(33, 39),
    dim: ansi(2, 22),
    bold: ansi(1, 22),
};
/** Colour only on a terminal, and never when NO_COLOR is set (https://no-color.org). */
export function paintFor(isTTY, env) {
    return isTTY && (env.NO_COLOR === undefined || env.NO_COLOR === "") ? coloured : plain;
}
export function plural(n, one, many = `${one}s`) {
    return `${n} ${n === 1 ? one : many}`;
}
export function capitalize(text) {
    return text.charAt(0).toUpperCase() + text.slice(1);
}
export function sentence(text) {
    return /[.!?]$/.test(text) ? text : `${text}.`;
}
export function duration(ms) {
    if (ms === undefined)
        return "";
    const seconds = Math.max(0, Math.round(ms / 1000));
    if (seconds < 60)
        return `${seconds}s`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60)
        return `${minutes}m ${seconds % 60}s`;
    return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}
export function changeWords(change) {
    return str(change)?.replaceAll("_", " ");
}
export function resultLabel(batch) {
    return str(batch.label) ?? capitalize(str(batch.result) ?? "unknown");
}
export const FROM_FILE = "ran the file's steps";
// A step inside a routine also says where it is: "Click Sign in. (step 2.3, in Admin login)".
export function stepText(entry) {
    const step = str(entry.step);
    const place = str(entry.stepWords);
    if (!place)
        return step;
    return step ? `${step} (${place})` : place;
}
const LABEL_WIDTH = 14;
function tone(paint, outcome, notStarted) {
    if (outcome === "passed")
        return paint.good;
    if (notStarted || outcome === "interrupted" || outcome === "cancelled")
        return paint.warn;
    return paint.bad;
}
function counter(position, total, paint) {
    const width = String(total).length;
    return paint.dim(`[${String(position).padStart(width)}/${total}]`);
}
function detailLines(entry, paint, indent) {
    const lines = [];
    const step = stepText(entry);
    const why = str(entry.why) ?? str(entry.notStarted);
    const url = str(entry.url);
    if (step)
        lines.push(`${indent}${paint.dim("Step:")} ${step}`);
    if (why)
        lines.push(`${indent}${paint.dim("Why:")}  ${why}`);
    if (url)
        lines.push(`${indent}${paint.dim("Link:")} ${url}`);
    return lines;
}
export function workflowLines(entry, position, total, paint) {
    const notStarted = str(entry.notStarted) !== undefined;
    const outcome = str(entry.outcome);
    const label = str(entry.label) ?? (notStarted ? "Can't run" : (outcome ?? str(entry.status) ?? ""));
    const name = str(entry.workflow) ?? str(entry.workflowId) ?? "A workflow";
    const time = duration(num(entry.durationMs));
    const notes = [entry.draft === true ? FROM_FILE : undefined, changeWords(entry.change)].filter(Boolean);
    const head = [
        counter(position, total, paint),
        tone(paint, outcome, notStarted)(label.padEnd(LABEL_WIDTH)),
        paint.bold(name),
    ];
    if (time)
        head.push(paint.dim(time));
    if (notes.length > 0)
        head.push(paint.dim(`(${notes.join(", ")})`));
    const lines = [head.join(" ")];
    if (outcome !== "passed") {
        // Indent past the "[n/n] " counter so the details sit under the label.
        const indent = " ".repeat(String(total).length * 2 + 4);
        lines.push(...detailLines(entry, paint, indent));
    }
    return lines;
}
const COUNT_WORDS = [
    ["passed", "passed"],
    ["notPassed", "did not pass"],
    ["notStarted", "could not run"],
    ["cancelled", "cancelled"],
    ["interrupted", "interrupted"],
    ["unfinished", "not finished"],
];
export function countsLine(counts) {
    if (!counts)
        return "";
    const parts = [];
    for (const [key, words] of COUNT_WORDS) {
        const n = num(counts[key]);
        if (n === undefined || (n === 0 && key !== "passed"))
            continue;
        parts.push(`${n} ${words}`);
    }
    const workflows = num(counts.workflows);
    return parts.join(", ") + (workflows === undefined ? "" : ` of ${plural(workflows, "workflow")}`);
}
const SINCE_WORDS = [
    ["stoppedPassing", "stopped passing"],
    ["stillNotPassing", "still not passing"],
    ["passingAgain", "passing again"],
    ["newNotPassing", "new and not passing"],
    ["newPassing", "new and passing"],
    ["stillPassing", "still passing"],
];
export function sinceLine(since) {
    if (!since)
        return undefined;
    const parts = [];
    for (const [key, words] of SINCE_WORDS) {
        const n = num(since[key]);
        if (n)
            parts.push(`${n} ${words}`);
    }
    return parts.length === 0 ? undefined : parts.join(", ");
}
// The wording for interrupted runs is the Belay app's own, typographic apostrophes included.
export const INTERRUPTED_LINE = "This run was interrupted before it could finish, so it has no result. Your app and your test aren’t the cause.";
export function interruptedWords(count) {
    return count === 1
        ? "One run was interrupted before it could finish, so it has no result. Your app and your test aren’t the cause, and it doesn’t count against your plan’s runs."
        : `${count} runs were interrupted before they could finish, so they have no result. Your app and your tests aren’t the cause, and they don’t count against your plan’s runs.`;
}
export function batchSummary(batch, paint) {
    const result = str(batch.result);
    const toneFor = result === "passed" ? paint.good : result === "failed" ? paint.bad : paint.warn;
    const environment = str(batch.environment);
    const what = [str(batch.ran), environment && `on ${environment}`].filter(Boolean).join(" ");
    const time = duration(num(batch.durationMs));
    const lines = [joinParts([paint.bold(toneFor(resultLabel(batch))), what, time], paint)];
    const counts = countsLine(obj(batch.counts));
    if (counts)
        lines.push(counts);
    const since = sinceLine(obj(batch.sinceLastBatch));
    if (since)
        lines.push(`Since the last batch: ${since}`);
    const url = str(batch.url);
    if (url)
        lines.push(`Batch: ${url}`);
    return lines;
}
export function runSummary(run, paint) {
    const outcome = str(run.outcome);
    const label = str(run.label) ?? outcome ?? str(run.status) ?? "Unknown";
    const time = duration(num(run.durationMs));
    const lines = [joinParts([paint.bold(tone(paint, outcome, false)(label)), runTitle(run), time], paint)];
    const first = obj(run.firstNonPassingStep);
    if (first && outcome !== "passed") {
        const step = stepText(first);
        const why = str(first.why);
        if (step)
            lines.push(`${paint.dim("Step:")} ${step}`);
        if (why)
            lines.push(`${paint.dim("Why:")}  ${why}`);
    }
    const url = str(run.url);
    if (url)
        lines.push(`Run: ${url}`);
    return lines;
}
export function batchStatusLines(batch, paint) {
    const workflows = arr(batch.workflows);
    const total = num(obj(batch.counts)?.workflows) ?? workflows.length;
    const id = str(batch.batchId);
    const project = str(batch.project);
    const startedBy = str(batch.startedBy);
    const lines = [
        `Batch ${id ?? ""}${project ? ` in ${project}` : ""}${startedBy ? `, started by ${startedBy}` : ""}`.trim(),
    ];
    workflows.forEach((entry, index) => {
        if (str(entry.status) === "finished" || str(entry.notStarted)) {
            lines.push(...workflowLines(entry, index + 1, total, paint));
            return;
        }
        const status = capitalize(str(entry.status) ?? "waiting");
        const name = str(entry.workflow) ?? str(entry.workflowId) ?? "";
        lines.push(`${counter(index + 1, total, paint)} ${paint.dim(status.padEnd(LABEL_WIDTH))} ${name}`);
    });
    if (str(batch.result) !== "running")
        return [...lines, ...batchSummary(batch, paint)];
    lines.push(joinParts([paint.warn("Running"), countsLine(obj(batch.counts))], paint));
    const url = str(batch.url);
    if (url)
        lines.push(`Batch: ${url}`);
    return lines;
}
export function runStatusLines(run, paint) {
    if (str(run.status) === "finished")
        return runSummary(run, paint);
    const status = capitalize(str(run.status) ?? "waiting");
    const lines = [joinParts([paint.warn(status), runTitle(run)], paint)];
    const url = str(run.url);
    if (url)
        lines.push(`Run: ${url}`);
    return lines;
}
function runTitle(run) {
    const name = str(run.workflow) ?? str(run.workflowId) ?? "The workflow";
    const environment = str(run.environment);
    return environment ? `${name} on ${environment}` : name;
}
function joinParts(parts, paint) {
    return parts.filter(Boolean).join(` ${paint.dim("·")} `);
}
