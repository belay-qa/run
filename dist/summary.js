import { arr, num, obj, str } from "./api.js";
import { FROM_FILE, changeWords, countsLine, duration, resultLabel, sinceLine, stepText } from "./format.js";
function cell(text) {
    return (text ?? "").replace(/\r?\n/g, " ").replaceAll("|", "\\|");
}
function link(text, url) {
    return url && /^https?:\/\//i.test(url) ? `[${cell(text)}](${url})` : cell(text);
}
export function batchMarkdown(batch, note) {
    const lines = [`### Belay: ${resultLabel(batch)}`, ""];
    const environment = str(batch.environment);
    const project = str(batch.project);
    const what = [str(batch.ran), environment && `on ${environment}`, project && `in ${project}`]
        .filter(Boolean)
        .join(" ");
    const time = duration(num(batch.durationMs));
    if (what || time)
        lines.push([what, time].filter(Boolean).join(" · "), "");
    const counts = countsLine(obj(batch.counts));
    if (counts)
        lines.push(counts, "");
    const since = sinceLine(obj(batch.sinceLastBatch));
    if (since)
        lines.push(`Since the last batch: ${since}`, "");
    if (note)
        lines.push(note, "");
    const notPassed = arr(batch.workflows).filter((w) => {
        const outcome = str(w.outcome);
        return str(w.notStarted) || (outcome !== undefined && outcome !== "passed");
    });
    if (notPassed.length > 0) {
        lines.push("| Workflow | Outcome | Step | Why |", "|---|---|---|---|");
        for (const w of notPassed) {
            const name = (str(w.workflow) ?? str(w.workflowId) ?? "") + (w.draft === true ? ` (${FROM_FILE})` : "");
            const change = changeWords(w.change);
            const outcome = cell(str(w.label) ?? str(w.outcome)) + (change ? ` (${cell(change)})` : "");
            const why = str(w.why) ?? str(w.notStarted);
            lines.push(`| ${link(name, str(w.url))} | ${outcome} | ${cell(stepText(w))} | ${cell(why)} |`);
        }
        lines.push("");
    }
    const url = str(batch.url);
    if (url)
        lines.push(`[Open the batch in Belay](${url})`, "");
    return lines.join("\n");
}
export function runMarkdown(run, note) {
    const label = str(run.label) ?? str(run.outcome) ?? str(run.status) ?? "Unknown";
    const lines = [`### Belay: ${label}`, ""];
    const name = str(run.workflow) ?? str(run.workflowId) ?? "";
    const environment = str(run.environment);
    const time = duration(num(run.durationMs));
    lines.push([`${name}${environment ? ` on ${environment}` : ""}`, time].filter(Boolean).join(" · "), "");
    if (note)
        lines.push(note, "");
    const first = obj(run.firstNonPassingStep);
    if (first && str(run.outcome) !== "passed") {
        lines.push("| Step | Outcome | Why |", "|---|---|---|");
        lines.push(`| ${cell(stepText(first))} | ${cell(str(first.label) ?? str(first.outcome))} | ${cell(str(first.why))} |`, "");
    }
    const url = str(run.url);
    if (url)
        lines.push(`[Open the run in Belay](${url})`, "");
    return lines.join("\n");
}
