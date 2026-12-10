import { actionInvocation } from "./action-inputs.js";
import { main } from "./main.js";
import { stopOnSignals } from "./signals.js";
const invocation = actionInvocation(process.env);
if (!invocation.ok) {
    process.stdout.write(`::error::${invocation.message}\n`);
    process.exitCode = 3;
}
else {
    // GitHub masks secrets already. This covers a key that reached the input some other way.
    process.stdout.write(`::add-mask::${invocation.key}\n`);
    const stop = stopOnSignals(process, (code) => process.exit(code));
    const { args, env } = invocation;
    process.exitCode = await main(args, { env, stdout: process.stdout, stderr: process.stderr, stop: stop.signal });
    stop.dispose();
}
