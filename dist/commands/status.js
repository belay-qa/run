import { resourcePath } from "../api.js";
import { batchOrRun, parseCommand, timeoutMinutes } from "../args.js";
import { EXIT, openSession, printJson, showHelp } from "../context.js";
import { batchStatusLines, runStatusLines } from "../format.js";
import { waitForBatch, waitForRun } from "../wait.js";
export async function statusCommand(args, ctx) {
    const { values, positionals } = parseCommand("status", args, {
        wait: { type: "boolean" },
        timeout: { type: "string" },
        json: { type: "boolean" },
    });
    if (values.help)
        return showHelp(ctx, "status");
    const { kind, id } = batchOrRun(positionals, "status");
    const wait = { timeoutMinutes: timeoutMinutes(values.timeout, "status"), owned: false };
    const session = openSession(ctx, "status", values.json === true);
    if (values.wait) {
        return kind === "batch" ? waitForBatch(session, id, wait) : waitForRun(session, id, wait);
    }
    const { api, out, paint, json } = session;
    const read = await api.get(resourcePath(kind, id), ctx.stop);
    if (json) {
        printJson(ctx, read);
    }
    else {
        const lines = kind === "batch" ? batchStatusLines(read, paint) : runStatusLines(read, paint);
        out.write(lines.join("\n") + "\n");
    }
    return EXIT.passed;
}
