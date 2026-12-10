# Run Belay

Runs your [Belay](https://docs.belayqa.com) browser tests from a GitHub Actions job. It starts a batch on a saved environment, prints a line as each workflow finishes, writes a job summary, and passes or fails the step on the batch's result.

```yaml
- uses: belay-qa/run@v1
  with:
    api-key: ${{ secrets.BELAY_API_KEY }}
    project: Switchback
    environment: staging
    tag: smoke
```

Make the key on your organization's **API keys** page in Belay and store it as a repository or organization secret. Never write the key into the workflow file.

## Inputs

| Input | Description |
|---|---|
| `api-key` | The organization's API key (required). |
| `project` | The project, by name or id. |
| `environment` | The saved environment to run on, by name or id (required). |
| `tag`, `folder`, `all`, `workflow`, `files` | What to run; give exactly one. `all: true` runs every workflow in the project; `workflow` is one workflow's id or exact name; `files` is workflow files in the repository, below. |
| `update` | With `files`, `true` saves the files to the project before running them. |
| `url` | Belay's address, if it is not `https://app.belayqa.com`. |
| `timeout-minutes` | How long to wait for the result (default 60). The batch keeps running after it. |

The commit, the branch, and a link to the job are sent along and shown on the batch's page.

## Workflow files

When your workflows are kept as YAML files in the repository, give their paths in `files`, one per line, from the repository's root: a file, a folder (every `.yaml` and `.yml` file in it), or a pattern with `*` and `**`. Check out the repository first.

A pull request's job runs the steps in its files and saves nothing, so a change to the application and its tests is tested with its own tests:

```yaml
- uses: actions/checkout@v5
- uses: belay-qa/run@v1
  with:
    api-key: ${{ secrets.BELAY_API_KEY }}
    project: Switchback
    environment: staging
    files: |
      belay/
```

The job that releases adds `update: true`: the files are saved to the project first, then run, so the saved workflows and their schedules follow what was released. It needs a key that can update workflows. The log and the job summary say what the save changed, each edit made in the app that it replaced, and each step that needs a change. A save that is refused starts nothing and fails the step.

A file Belay can't read starts nothing: the step fails with every problem as `path:line`.

## Outputs

| Output | Description |
|---|---|
| `batch-id` | The batch's id. |
| `run-id` | With `workflow`, the run's id. |
| `result` | `passed`, `failed`, or `incomplete`; with `workflow`, the run's outcome; `running` if the step stopped waiting first. |
| `url` | The batch's page in Belay, or with `workflow` the run's. |

## The step's result

The step passes when every workflow passed. It fails when a workflow failed or something was not verified. A run that was interrupted before it could finish says nothing about your app and has no result; when interrupted runs are the batch's only trouble they are run again once, and if they are interrupted again the step fails with exit code 2 and says so. Cancelling the job cancels the batch.

The action is the [`belay` command](https://www.npmjs.com/package/@belayqa/cli) packaged for GitHub; it runs on GitHub's Node 24 runtime (`runs.using: node24`) and needs nothing installed.

## License

[MIT](LICENSE)
