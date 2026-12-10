export class UsageError extends Error {
    command;
    constructor(message, command) {
        super(message);
        this.command = command;
    }
}
/** A failure that takes several lines to explain. */
export class Refusal extends Error {
    lines;
    constructor(lines) {
        super(lines[0]);
        this.lines = lines;
    }
}
/** The command was stopped and has already said so. */
export class Stopped extends Error {
}
