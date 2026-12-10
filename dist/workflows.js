import { arr, str } from "./api.js";
import { UsageError } from "./errors.js";
export function isWorkflowId(value) {
    return /^wf-/i.test(value);
}
export async function workflowId(api, project, workflow, command, stop) {
    if (isWorkflowId(workflow))
        return workflow;
    const answer = await api.get(`/workflows?project=${encodeURIComponent(project)}`, stop);
    const idOf = (w) => str(w.workflowId) ?? str(w.id);
    const matches = arr(answer.workflows).filter((w) => (str(w.name) ?? str(w.workflow)) === workflow);
    const id = matches.length === 1 ? idOf(matches[0]) : undefined;
    if (id)
        return id;
    if (matches.length > 1) {
        const ids = matches.map(idOf).join(", ");
        throw new UsageError(`${matches.length} workflows in ${project} are named "${workflow}": ${ids}. Pass one of their ids to --workflow.`, command);
    }
    throw new UsageError(`No workflow named "${workflow}" in ${project}. "belay list workflows --project ${JSON.stringify(project)}" lists them.`, command);
}
