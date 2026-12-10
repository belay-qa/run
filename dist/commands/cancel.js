import { resourcePath } from "../api.js";
import { batchOrRun, parseCommand } from "../args.js";
import { EXIT, connect, printJson, showHelp } from "../context.js";
import { cancelWords } from "../wait.js";
export async function cancelCommand(args, ctx) {
    const { values, positionals } = parseCommand("cancel", args, { json: { type: "boolean" } });
    if (values.help)
        return showHelp(ctx, "cancel");
    const { kind, id } = batchOrRun(positionals, "cancel");
    const api = connect(ctx, "cancel");
    const answer = await api.post(`${resourcePath(kind, id)}/cancel`, { signal: ctx.stop });
    if (values.json)
        printJson(ctx, answer);
    else
        ctx.stdout.write(cancelWords(kind, id, answer) + "\n");
    return EXIT.passed;
}
