/** The first SIGINT or SIGTERM aborts the signal so the command can cancel what it started. A second one exits. */
export function stopOnSignals(source, exit) {
    const controller = new AbortController();
    const onSignal = () => {
        if (controller.signal.aborted)
            exit(3);
        else
            controller.abort();
    };
    source.on("SIGINT", onSignal);
    source.on("SIGTERM", onSignal);
    return {
        signal: controller.signal,
        dispose() {
            source.off("SIGINT", onSignal);
            source.off("SIGTERM", onSignal);
        },
    };
}
