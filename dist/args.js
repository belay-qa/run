import { parseArgs } from "node:util";
import { kindOf } from "./api.js";
import { UsageError } from "./errors.js";
export function parseCommand(command, args, options) {
    try {
        return parseArgs({
            args,
            options: { ...options, help: { type: "boolean", short: "h" } },
            allowPositionals: true,
            strict: true,
        });
    }
    catch (error) {
        // Node appends advice about "--" to unknown-option errors, which only confuses here.
        const message = error instanceof Error ? error.message.replace(/\. To specify a positional argument.*$/s, ".") : String(error);
        throw new UsageError(message, command);
    }
}
export function timeoutMinutes(value, command) {
    if (value === undefined)
        return 60;
    const minutes = Number(value);
    if (!Number.isFinite(minutes) || minutes <= 0) {
        throw new UsageError(`--timeout must be a number of minutes above 0, not "${value}".`, command);
    }
    return minutes;
}
export function batchOrRun(positionals, command) {
    if (positionals.length === 0)
        throw new UsageError("Give a batch id (batch-...) or a run id (run-...).", command);
    if (positionals.length > 1)
        throw new UsageError("Give one id.", command);
    const [id] = positionals;
    const kind = kindOf(id);
    if (!kind)
        throw new UsageError(`"${id}" is not a batch id (batch-...) or a run id (run-...).`, command);
    return { kind, id };
}
export function flagList(names) {
    return names.map((name) => `--${name}`).join(", ");
}
