import { arr } from "../api.js";
import { parseCommand } from "../args.js";
import { EXIT, openSession, printJson, showHelp } from "../context.js";
import { UsageError } from "../errors.js";
import { collectFiles } from "../files.js";
import { cannotRun, fileProblemLines, filesReportLines, unreadableFiles, unreadableFilesProblem, } from "../files-report.js";
import { postWithRetry } from "../wait.js";
export async function checkCommand(args, ctx) {
    const { values, positionals: paths } = parseCommand("check", args, {
        project: { type: "string" },
        json: { type: "boolean" },
    });
    if (values.help)
        return showHelp(ctx, "check");
    const { project } = values;
    if (!project)
        throw new UsageError("--project is required: the project, by name or id.", "check");
    if (paths.length === 0) {
        throw new UsageError("Give the workflow files to check: files, folders, or patterns such as belay/**/*.yaml.", "check");
    }
    const files = collectFiles(paths, ctx.cwd ?? process.cwd());
    const session = openSession(ctx, "check", values.json === true);
    const { json, paint } = session;
    let answer;
    try {
        answer = await postWithRetry(session, "check", "/workflow-files/check", { project, files });
    }
    catch (error) {
        // Unreadable files are a finding of the check, not a failure of the command, so they go to stdout.
        const problem = unreadableFilesProblem(error);
        if (!problem)
            throw error;
        if (json) {
            printJson(ctx, problem);
        }
        else {
            ctx.stdout.write(fileProblemLines(problem).join("\n") + "\n");
            ctx.stdout.write(`${unreadableFiles(problem)} could not be read.\n`);
        }
        return EXIT.couldNotRun;
    }
    if (json)
        printJson(ctx, answer);
    else
        ctx.stdout.write(filesReportLines(answer, "check", paint).join("\n") + "\n");
    return arr(answer.files).some(cannotRun) ? EXIT.failed : EXIT.passed;
}
