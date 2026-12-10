import { ApiError } from "./api.js";
import { cancelCommand } from "./commands/cancel.js";
import { checkCommand } from "./commands/check.js";
import { listCommand } from "./commands/list.js";
import { pullCommand } from "./commands/pull.js";
import { runCommand } from "./commands/run.js";
import { statusCommand } from "./commands/status.js";
import { EXIT } from "./context.js";
import { Refusal, Stopped, UsageError } from "./errors.js";
import { HELP } from "./help.js";
import { VERSION } from "./version.js";
export { EXIT } from "./context.js";
/** Runs one `belay` command and returns its exit code. It never throws. */
export async function main(argv, ctx) {
    const [command, ...args] = argv;
    try {
        switch (command) {
            case undefined:
                ctx.stdout.write(HELP.main + "\n");
                return EXIT.couldNotRun;
            case "help":
            case "--help":
            case "-h":
                ctx.stdout.write(HELP.main + "\n");
                return EXIT.passed;
            case "--version":
            case "-v":
                ctx.stdout.write(VERSION + "\n");
                return EXIT.passed;
            case "run":
                return await runCommand(args, ctx);
            case "check":
                return await checkCommand(args, ctx);
            case "pull":
                return await pullCommand(args, ctx);
            case "status":
                return await statusCommand(args, ctx);
            case "cancel":
                return await cancelCommand(args, ctx);
            case "list":
                return await listCommand(args, ctx);
            default:
                throw new UsageError(`Unknown command "${command}".`, "main");
        }
    }
    catch (error) {
        return report(error, ctx);
    }
}
function report(error, ctx) {
    const say = (line) => ctx.stderr.write(line + "\n");
    if (error instanceof Stopped) {
        // Already reported where it was thrown.
    }
    else if (error instanceof UsageError) {
        say(`belay: ${error.message}`);
        say(error.command === "main"
            ? `Run "belay --help" to see the commands.`
            : `Run "belay ${error.command} --help" to see its options.`);
    }
    else if (error instanceof ApiError && error.code === "unauthorized") {
        // The API's own message is about the Authorization header, which the user never wrote.
        say("belay: Belay did not accept the key in BELAY_API_KEY: no key has that value, or it was revoked.");
        say("Make a key on the organization's API keys page and put it in the pipeline's secrets.");
    }
    else if (error instanceof Refusal) {
        const [first, ...rest] = error.lines;
        say(`belay: ${first}`);
        rest.forEach(say);
    }
    else {
        say(`belay: ${error instanceof Error ? error.message : String(error)}`);
        if (error instanceof ApiError && error.code === "limit_reached" && error.retryAt) {
            say(`Runs can start again at ${error.retryAt}.`);
        }
    }
    return EXIT.couldNotRun;
}
