import { VERSION } from "./version.js";
const ENVIRONMENT = `Environment:
  BELAY_API_KEY   The organization's API key (required). Never pass it as an argument.
  BELAY_URL       Belay's address (default https://app.belayqa.com).`;
export const HELP = {
    main: `belay ${VERSION}: run Belay's browser tests from a pipeline.

Usage:
  belay run --project <project> --environment <environment> (--tag <tag> | --folder <folder> | --all | --workflow <workflow>)
  belay run --project <project> --environment <environment> [--update] <workflow files...>
  belay check --project <project> <workflow files...>
  belay pull --project <project> [--tag <tag> | --folder <folder> | --workflow <workflow>] [--out <folder>]
  belay status <batch or run id> [--wait]
  belay cancel <batch or run id>
  belay list projects | environments | workflows | tags | batches | runs

Run "belay <command> --help" for a command's options.

${ENVIRONMENT}

Exit codes:
  0  Passed (or, with --no-wait, the start was accepted)
  1  Failed, or incomplete: something was not verified
  2  Runs were interrupted before they could finish, even after running them again once,
     and nothing failed
  3  The command could not do its job: wrong arguments, a workflow file that cannot be read,
     the key refused, something not found, a run limit, the network, or the timeout
     ("belay check" has its own: 0 every step understood, 1 a step needs a change, 3 as above)`,
    run: `Usage: belay run --project <project> --environment <environment> (--tag <tag> | --folder <folder> | --all | --workflow <workflow>) [options]
       belay run --project <project> --environment <environment> [options] [--update] <workflow files...>

Starts a batch of workflows (or one workflow's run, with --workflow), prints a line as each
workflow finishes, and exits by the result.

Choose what runs (exactly one):
  --tag <tag>            Every workflow with this tag
  --folder <folder>      Every workflow in this folder
  --all                  Every workflow in the project
  --workflow <workflow>  One workflow, by its id (wf-...) or its exact name
  <workflow files...>    The steps in these files, after the options: files, folders (every .yaml
                         and .yml file in them), or patterns with * and ** such as "belay/**/*.yaml",
                         which the command matches itself. Belay runs each file's own steps and
                         saves nothing; a file the same as its saved workflow runs as that workflow.
                         A routine's file (kind: routine) is not run on its own: the workflows' files
                         are run with it in place of the saved routine.

Workflow files:
  --update               Save the files to the project first, then run them: new workflows are made,
                         changed ones are replaced by their file, and an edit made in the app since
                         is replaced and named. Routines' files are saved with them, and each says how
                         many workflows run it. A save that is refused starts nothing.
                         For the pipeline that releases; it needs a key that can update workflows.

Options:
  --project <project>          The project, by name or id (required, except with a workflow id)
  --environment <environment>  The environment to run on, by name or id (required)
  --no-wait                    Start it, print its id and link, and exit 0
  --timeout <minutes>          How long to wait for the result (default 60). The batch keeps running after it.
  --json                       Print the final batch or run as JSON on stdout; progress goes to stderr
  --commit <sha>               The commit being tested, for a batch (filled in on GitHub Actions and GitLab CI)
  --branch <name>              The branch being tested (filled in on GitHub Actions and GitLab CI)
  --link <url>                 A link back to the pipeline (filled in on GitHub Actions and GitLab CI)
  -h, --help                   Show this help

When runs are interrupted before they could finish and nothing else went wrong, they are run
again once. On Ctrl+C or when the job is cancelled, the batch is cancelled too.

A file that cannot be read is listed as path:line with what to change, and nothing starts (exit 3).
At most 500 files and 4 MB in one run.

${ENVIRONMENT}

Exit codes: 0 passed, 1 failed or incomplete, 2 runs were interrupted, 3 the command could not do its job.`,
    check: `Usage: belay check --project <project> [options] <workflow files...>

Reads workflow files the way a save would, and says what a save would change and each step that
needs a change, as path:line. Nothing is saved and nothing runs. Files, folders, and patterns are
taken as "belay run" takes them.

Options:
  --project <project>  The project, by name or id (required)
  --json               Print Belay's answer as JSON on stdout
  -h, --help           Show this help

${ENVIRONMENT}

Exit codes:
  0  Every file reads and every step is understood
  1  A step needs a change, so its workflow can't run until it is changed
  3  A file cannot be read, or the command could not do its job`,
    pull: `Usage: belay pull --project <project> [--tag <tag> | --folder <folder> | --workflow <workflow>] [options]

Writes the project's workflows as files, to keep them in your repository: each at
<folder>/<file id>.yaml under --out, folders made as needed. With no --tag, --folder, or --workflow,
the project's routines (reusable steps) are written too, at routines/<file id>.yaml. It says which
files it wrote and which were already the same; it never deletes a file.

Choose which workflows (at most one; none is every workflow in the project):
  --tag <tag>            Every workflow with this tag
  --folder <folder>      Every workflow in this folder
  --workflow <workflow>  One workflow, by its id (wf-...) or its exact name

Options:
  --project <project>  The project, by name or id (required)
  --out <folder>       Where to write the files (default belay)
  --json               Print what was written as JSON on stdout; the lines go to stderr
  -h, --help           Show this help

${ENVIRONMENT}`,
    status: `Usage: belay status <batch or run id> [options]

Prints a batch (batch-...) or a run (run-...) as it is now.

Options:
  --wait               Follow it to the end and exit by its result (0, 1, 2, or 3), as "belay run" does.
                       It never cancels or reruns anything.
  --timeout <minutes>  With --wait, how long to wait (default 60)
  --json               Print it as JSON on stdout
  -h, --help           Show this help

${ENVIRONMENT}`,
    cancel: `Usage: belay cancel <batch or run id> [options]

Cancels a batch (batch-...) or a run (run-...). Queued runs are cancelled; a running run finishes
the step it is on.

Options:
  --json      Print Belay's answer as JSON on stdout
  -h, --help  Show this help

${ENVIRONMENT}`,
    list: `Usage: belay list <what> [options]

  belay list projects
  belay list environments --project <project>
  belay list workflows    --project <project> [--tag <tag>] [--folder <folder>]
  belay list tags         --project <project>   (its folders and its tags)
  belay list batches      --project <project> [--environment <environment>] [--tag <tag>] [--folder <folder>] [--result <result>] [--limit <n>]
  belay list runs         [--project <project>] [--workflow <workflow id>] [--batch <batch id>] [--limit <n>]

Options:
  --json      Print Belay's answer as JSON on stdout
  -h, --help  Show this help

${ENVIRONMENT}`,
};
