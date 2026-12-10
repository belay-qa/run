import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { arr } from "../api.js";
import { flagList, parseCommand } from "../args.js";
import { EXIT, connect, printJson, showHelp } from "../context.js";
import { Refusal, UsageError } from "../errors.js";
import { safeTarget } from "../files.js";
import { plural } from "../format.js";
import { workflowId } from "../workflows.js";
const SELECTORS = ["tag", "folder", "workflow"];
export async function pullCommand(args, ctx) {
    const { values, positionals } = parseCommand("pull", args, {
        project: { type: "string" },
        tag: { type: "string" },
        folder: { type: "string" },
        workflow: { type: "string" },
        out: { type: "string" },
        json: { type: "boolean" },
    });
    if (values.help)
        return showHelp(ctx, "pull");
    if (positionals.length > 0) {
        throw new UsageError(`"belay pull" takes no paths; got "${positionals[0]}". Say where to write with --out.`, "pull");
    }
    const selectors = SELECTORS.filter((name) => values[name] !== undefined);
    if (selectors.length > 1) {
        throw new UsageError(`Choose one of ${flagList(selectors)}, or none for every workflow, not several.`, "pull");
    }
    const { project } = values;
    if (!project)
        throw new UsageError("--project is required: the project, by name or id.", "pull");
    const outName = values.out ?? "belay";
    if (outName.trim() === "")
        throw new UsageError("--out names the folder to write the files in.", "pull");
    const cwd = ctx.cwd ?? process.cwd();
    const outDir = resolve(cwd, outName);
    const shown = (absolute) => relative(cwd, absolute).split(sep).join("/") || ".";
    const out = values.json ? ctx.stderr : ctx.stdout;
    const api = connect(ctx, "pull");
    const query = new URLSearchParams({ project });
    if (values.tag !== undefined)
        query.set("tag", values.tag);
    if (values.folder !== undefined)
        query.set("folder", values.folder);
    if (values.workflow !== undefined) {
        query.set("workflow", await workflowId(api, project, values.workflow, "pull", ctx.stop));
    }
    const files = arr((await api.get(`/workflow-files?${query}`, ctx.stop)).files);
    // Validate every path before writing any file: one bad path means nothing is written.
    const planned = [];
    const problems = [];
    const targets = new Set();
    for (const file of files) {
        const path = typeof file.path === "string" ? file.path : "";
        const content = typeof file.content === "string" ? file.content : undefined;
        const safe = safeTarget(outDir, path);
        if (!safe.ok) {
            problems.push(`"${path}": ${safe.problem}.`);
        }
        else if (content === undefined) {
            problems.push(`"${path}": Belay sent no text for it.`);
        }
        else if (targets.has(safe.target.toLowerCase())) {
            problems.push(`"${path}": Belay sent two files for this path.`);
        }
        else {
            targets.add(safe.target.toLowerCase());
            planned.push({ target: safe.target, content });
        }
    }
    if (problems.length > 0) {
        const paths = problems.length === 1 ? "a path" : "paths";
        throw new Refusal([
            `Belay sent ${paths} that would not stay inside ${shown(outDir)}, so nothing was written:`,
            ...problems.map((problem) => `  ${problem}`),
        ]);
    }
    const written = [];
    const same = [];
    for (const { target, content } of planned) {
        if (sameText(readIfExists(target), content)) {
            same.push(shown(target));
            out.write(`Already the same: ${shown(target)}\n`);
            continue;
        }
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, content, "utf8");
        written.push(shown(target));
        out.write(`Wrote ${shown(target)}\n`);
    }
    if (files.length === 0) {
        out.write("Belay has no workflows to write for that.\n");
    }
    else {
        const counts = `${written.length} written, ${same.length} already the same`;
        out.write(`${plural(files.length, "workflow file")} in ${shown(outDir)}: ${counts}.\n`);
    }
    if (values.json)
        printJson(ctx, { out: shown(outDir), written, same });
    return EXIT.passed;
}
function readIfExists(path) {
    try {
        return readFileSync(path, "utf8");
    }
    catch {
        return undefined;
    }
}
/** Line endings are ignored, so a checkout that converted the file to CRLF is not rewritten. */
function sameText(existing, content) {
    return existing !== undefined && existing.replaceAll("\r\n", "\n") === content.replaceAll("\r\n", "\n");
}
