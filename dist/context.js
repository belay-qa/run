import { Api } from "./api.js";
import { UsageError } from "./errors.js";
import { paintFor } from "./format.js";
import { HELP } from "./help.js";
export const EXIT = { passed: 0, failed: 1, couldNotFinish: 2, couldNotRun: 3 };
const DEFAULT_URL = "https://app.belayqa.com";
export function connect(ctx, command) {
    const key = ctx.env.BELAY_API_KEY;
    if (!key) {
        throw new UsageError("BELAY_API_KEY is not set. Make a key on the organization's API keys page and put it in the pipeline's secrets.", command);
    }
    const base = ctx.env.BELAY_URL || DEFAULT_URL;
    let url;
    try {
        url = new URL(base);
    }
    catch {
        throw new UsageError(`BELAY_URL is not an address: "${base}".`, command);
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") {
        throw new UsageError("BELAY_URL must be an http or https address.", command);
    }
    return new Api({ baseUrl: base, key, fetch: ctx.fetch ?? fetch, requestTimeoutMs: ctx.requestTimeoutMs });
}
export function openSession(ctx, command, json) {
    const api = connect(ctx, command);
    const out = json ? ctx.stderr : ctx.stdout;
    return { api, ctx, out, paint: paintFor(out.isTTY === true, ctx.env), json };
}
export function showHelp(ctx, command) {
    ctx.stdout.write(HELP[command] + "\n");
    return EXIT.passed;
}
export function printJson(ctx, value) {
    ctx.stdout.write(JSON.stringify(value, null, 2) + "\n");
}
