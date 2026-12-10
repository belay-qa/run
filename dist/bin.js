#!/usr/bin/env node
import { main } from "./main.js";
import { stopOnSignals } from "./signals.js";
const stop = stopOnSignals(process, (code) => process.exit(code));
const { argv, env, stdout, stderr } = process;
process.exitCode = await main(argv.slice(2), { env, stdout, stderr, stop: stop.signal });
stop.dispose();
