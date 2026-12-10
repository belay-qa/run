// GitHub passes each input as INPUT_<NAME>, upper-cased. Hyphens are kept, so `api-key` is `INPUT_API-KEY`.
function input(env, name) {
    return env[`INPUT_${name.replace(/ /g, "_").toUpperCase()}`]?.trim() || undefined;
}
export function actionInvocation(env) {
    const key = input(env, "api-key");
    if (!key) {
        return {
            ok: false,
            message: "The api-key input is required: pass the organization's key from a secret, such as ${{ secrets.BELAY_API_KEY }}.",
        };
    }
    const args = ["run"];
    for (const name of ["project", "environment", "tag", "folder", "workflow"]) {
        const value = input(env, name);
        if (value !== undefined)
            args.push(`--${name}`, value);
    }
    for (const name of ["all", "update"]) {
        const value = input(env, name) ?? "false";
        if (!/^(true|false)$/i.test(value)) {
            return { ok: false, message: `The ${name} input is true or false, not "${value}".` };
        }
        if (value.toLowerCase() === "true")
            args.push(`--${name}`);
    }
    const timeout = input(env, "timeout-minutes");
    if (timeout !== undefined)
        args.push("--timeout", timeout);
    // One path per line, after "--" so that a path is never read as an option.
    const files = (input(env, "files") ?? "")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line !== "");
    if (files.length > 0)
        args.push("--", ...files);
    const childEnv = { ...env, BELAY_API_KEY: key };
    const url = input(env, "url");
    if (url !== undefined)
        childEnv.BELAY_URL = url;
    return { ok: true, args, env: childEnv, key };
}
