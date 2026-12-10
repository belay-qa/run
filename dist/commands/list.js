import { arr, obj } from "../api.js";
import { parseCommand } from "../args.js";
import { EXIT, connect, printJson, showHelp } from "../context.js";
import { UsageError } from "../errors.js";
import { capitalize } from "../format.js";
const FILTERS = ["project", "environment", "tag", "folder", "result", "limit", "workflow", "batch"];
const LISTS = {
    projects: {
        path: "/projects",
        member: "projects",
        filters: [],
        needsProject: false,
        columns: [["name"], ["projectId", "id"]],
    },
    environments: {
        path: "/environments",
        member: "environments",
        filters: ["project"],
        needsProject: true,
        columns: [["name"], ["baseUrl", "url"], ["environmentId", "id"]],
    },
    workflows: {
        path: "/workflows",
        member: "workflows",
        filters: ["project", "tag", "folder"],
        needsProject: true,
        columns: [["name", "workflow"], ["folder"], ["tags"], ["workflowId", "id"]],
    },
    tags: {
        path: "/tags",
        member: "tags",
        filters: ["project"],
        needsProject: true,
        columns: [["name", "tag"], ["workflows", "count"]],
        sections: [
            { member: "folders", title: "folder" },
            { member: "tags", title: "tag" },
        ],
    },
    batches: {
        path: "/batches",
        member: "batches",
        filters: ["project", "environment", "tag", "folder", "result", "limit"],
        needsProject: true,
        columns: [["batchId", "id"], ["label", "result"], ["ran"], ["environment"], ["createdAt"]],
    },
    runs: {
        path: "/runs",
        member: "runs",
        filters: ["project", "workflow", "batch", "limit"],
        needsProject: false,
        columns: [["runId", "id"], ["label", "outcome", "status"], ["workflow"], ["environment"], ["createdAt"]],
    },
};
export async function listCommand(args, ctx) {
    const { values, positionals } = parseCommand("list", args, {
        project: { type: "string" },
        environment: { type: "string" },
        tag: { type: "string" },
        folder: { type: "string" },
        result: { type: "string" },
        limit: { type: "string" },
        workflow: { type: "string" },
        batch: { type: "string" },
        json: { type: "boolean" },
    });
    if (values.help)
        return showHelp(ctx, "list");
    const [what] = positionals;
    if (positionals.length !== 1 || !Object.hasOwn(LISTS, what)) {
        throw new UsageError(`Say what to list: ${Object.keys(LISTS).join(", ")}.`, "list");
    }
    const spec = LISTS[what];
    const query = new URLSearchParams();
    for (const name of FILTERS) {
        const value = values[name];
        if (value === undefined)
            continue;
        if (!spec.filters.includes(name))
            throw new UsageError(`"belay list ${what}" does not take --${name}.`, "list");
        if (name === "limit" && !/^[1-9]\d*$/.test(value)) {
            throw new UsageError(`--limit must be a whole number above 0, not "${value}".`, "list");
        }
        query.set(name, value);
    }
    if (spec.needsProject && !values.project)
        throw new UsageError(`"belay list ${what}" needs --project.`, "list");
    const api = connect(ctx, "list");
    const answer = await api.get(spec.path + (query.size > 0 ? `?${query}` : ""), ctx.stop);
    if (values.json)
        printJson(ctx, answer);
    else
        ctx.stdout.write(renderList(what, spec, answer) + "\n");
    return EXIT.passed;
}
export function renderList(what, spec, answer) {
    if (spec.sections) {
        return spec.sections
            .map(({ member, title }) => {
            const items = arr(answer[member]).map((item) => ({ ...item, [title]: item.name }));
            const columns = [[title], ...spec.columns.slice(1)];
            return renderList(member, { ...spec, member, columns, sections: undefined }, { [member]: items });
        })
            .join("\n\n");
    }
    const items = itemsOf(answer, spec.member);
    if (items.length === 0)
        return `No ${what}.`;
    const has = (key) => items.some((item) => item[key] !== undefined);
    const columns = spec.columns.filter((keys) => keys.some(has));
    if (columns.length === 0)
        return items.map(keyValues).join("\n");
    // The header names the first key any item has. Each row then shows the first key that row has, so an
    // unfinished run shows its status in the column where finished runs show their label.
    const header = columns.map((keys) => keys.find(has));
    const rows = [header, ...items.map((item) => columns.map((keys) => cell(item, keys)))];
    const widths = header.map((_, i) => Math.max(...rows.map((row) => row[i].length)));
    return rows
        .map((row) => row.map((value, i) => (i === row.length - 1 ? value : value.padEnd(widths[i]))).join("  ").trimEnd())
        .join("\n");
}
// Falls back to the first array in the response when `member` is missing.
function itemsOf(answer, member) {
    const found = Array.isArray(answer[member]) ? answer[member] : Object.values(answer).find(Array.isArray);
    const list = found ?? [];
    return list.map((item) => (typeof item === "string" ? { name: item } : (obj(item) ?? {})));
}
function show(value) {
    if (value === undefined || value === null)
        return "";
    if (Array.isArray(value))
        return value.map(show).join(", ");
    return typeof value === "object" ? JSON.stringify(value) : String(value);
}
function cell(item, keys) {
    const key = keys.find((k) => item[k] !== undefined);
    if (key === undefined)
        return "";
    const value = show(item[key]);
    // A raw status standing in for a label is capitalized to match: "running" beside "Passed" reads "Running".
    return key !== keys[0] && (key === "status" || key === "outcome") ? capitalize(value) : value;
}
function keyValues(item) {
    return Object.entries(item)
        .filter(([, value]) => value === null || typeof value !== "object")
        .map(([key, value]) => `${key}=${show(value)}`)
        .join("  ");
}
