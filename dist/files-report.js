import { ApiError, arr, num, obj, str } from "./api.js";
import { plural } from "./format.js";
const CHANGES = ["created", "updated", "restored", "unchanged"];
const SAVED = {
    created: (n) => `${n} new`,
    updated: (n) => `${n} updated`,
    restored: (n) => `${n} restored`,
    unchanged: (n) => `${n} unchanged`,
};
const WOULD = {
    created: (n) => `add ${n}`,
    updated: (n) => `update ${n}`,
    restored: (n) => `restore ${n}`,
    unchanged: (n) => `leave ${n} unchanged`,
};
const andList = new Intl.ListFormat("en", { style: "long", type: "conjunction" });
function at(path, line) {
    const n = num(line);
    return `${path ?? "a file"}${n !== undefined && n > 0 ? `:${n}` : ""}`;
}
export function unreadableFilesProblem(error) {
    if (!(error instanceof ApiError) || error.code !== "invalid")
        return undefined;
    return arr(error.problem.files).length > 0 ? error.problem : undefined;
}
export function fileProblemLines(problem) {
    return arr(problem.files).map((file) => {
        const problem = str(file.problem) ?? "This file could not be read.";
        return `${at(str(file.path), file.line)}: ${problem}`;
    });
}
export function unreadableFiles(problem) {
    // A file with several problems counts once.
    const count = new Set(arr(problem.files).map((f) => str(f.path))).size;
    return count === 1 ? "A file" : `${count} files`;
}
// "2026-11-12 16:02 UTC"
function utc(iso) {
    if (!iso)
        return "";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime()))
        return iso;
    return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}
function countsLine(answer, kind) {
    const count = (key) => num(answer[key]) ?? 0;
    const total = arr(answer.files).length || CHANGES.reduce((sum, key) => sum + count(key), 0);
    const words = kind === "save" ? SAVED : WOULD;
    const parts = CHANGES.filter((key) => count(key) > 0).map((key) => words[key](count(key)));
    if (kind === "save") {
        return `Saved ${plural(total, "workflow file")}${parts.length > 0 ? `: ${parts.join(", ")}` : ""}.`;
    }
    const changes = parts.length > 0 ? `: a save would ${andList.format(parts)}` : "";
    return `Checked ${plural(total, "workflow file")}${changes}.`;
}
function replacedEditLines(files, kind, paint) {
    const lines = [];
    for (const file of files) {
        const edit = obj(file.replacedEdit);
        if (!edit)
            continue;
        const name = str(file.workflow) ?? str(file.fileId) ?? str(file.path) ?? "A workflow";
        const by = str(edit.by);
        const on = utc(str(edit.at));
        const verb = kind === "save" ? "Replaced" : "A save would replace";
        const path = str(file.path);
        lines.push(paint.warn(`${verb} an edit made in the app to ${name}${by ? ` by ${by}` : ""}${on ? ` on ${on}` : ""}`) +
            `${path ? ` (${path})` : ""}.`);
    }
    return lines;
}
function routineLines(files, kind, paint) {
    const lines = [];
    for (const file of files) {
        const used = num(file.usedBy);
        if (str(file.kind) !== "routine" || used === undefined)
            continue;
        const name = str(file.workflow) ?? str(file.fileId) ?? "A routine";
        const path = str(file.path);
        const usage = used === 0 ? "no workflow runs it yet" : `${plural(used, "workflow")} ${used === 1 ? "runs" : "run"} it`;
        const title = `The routine ${name}${path ? ` (${path})` : ""}: ${usage}`;
        const broken = num(file.noLongerRun) ?? 0;
        if (broken <= 0) {
            lines.push(`${title}.`);
            continue;
        }
        const which = broken === used ? (used === 1 ? "it" : "all of them") : `${broken} of them`;
        const effect = kind === "save" ? `${which} can't run now` : `a save would leave ${which} unable to run`;
        lines.push(paint.warn(`${title}, and ${effect}.`));
    }
    return lines;
}
function stepLines(file, paint) {
    const path = str(file.path);
    const steps = arr(file.steps);
    const lines = [];
    for (const step of steps) {
        const needs = str(step.needs) ?? "Needs a change";
        lines.push(`${at(path, step.line)}: ${paint.warn(needs)}: ${str(step.step) ?? ""}`.trimEnd());
        const reason = str(step.reason);
        if (reason)
            lines.push(`    ${paint.dim("Why:")} ${reason}`);
        const suggestion = str(step.suggestion);
        if (suggestion)
            lines.push(`    ${paint.dim("Try:")} ${suggestion}`);
        const replacement = Array.isArray(step.replacement)
            ? step.replacement.filter((r) => typeof r === "string" && r !== "")
            : [];
        if (replacement.length > 0) {
            lines.push(`    ${paint.dim("As separate steps:")}`);
            for (const r of replacement)
                lines.push(`      - ${r}`);
        }
    }
    if (steps.length === 0 && file.canRun === false) {
        const name = str(file.workflow) ?? str(file.fileId) ?? "This workflow";
        const url = str(file.url);
        lines.push(`${at(path)}: ${paint.warn(`${name} can't run yet.`)}${url ? ` Open it to see why: ${url}` : ""}`);
    }
    return lines;
}
export function cannotRun(file) {
    return file.canRun === false || arr(file.steps).length > 0;
}
export function filesReportLines(answer, kind, paint) {
    const files = arr(answer.files);
    const lines = [
        countsLine(answer, kind),
        ...replacedEditLines(files, kind, paint),
        ...routineLines(files, kind, paint),
    ];
    const blocked = files.filter(cannotRun);
    if (blocked.length === 0)
        return lines;
    for (const file of blocked)
        lines.push(...stepLines(file, paint));
    const steps = blocked.reduce((sum, file) => sum + arr(file.steps).length, 0);
    const what = steps > 0 ? `${plural(steps, "step")} ${steps === 1 ? "needs" : "need"} a change` : "Something needs a change";
    const one = steps === 1 || (steps === 0 && blocked.length === 1);
    lines.push(`${what}: ${plural(blocked.length, "workflow")} can't run until ${one ? "it is" : "they are"} changed.`);
    return lines;
}
