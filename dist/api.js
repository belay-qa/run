import { USER_AGENT } from "./version.js";
const STATUS_CODES = {
    400: "invalid",
    401: "unauthorized",
    403: "forbidden",
    404: "not_found",
    429: "too_many_requests",
};
export class ApiError extends Error {
    status;
    code;
    retryAt;
    retryAfterMs;
    problem;
    constructor(status, problem, retryAfterMs) {
        super(str(problem.detail) ?? str(problem.title) ?? `Belay answered HTTP ${status}.`);
        this.status = status;
        this.code = str(problem.code) ?? STATUS_CODES[status] ?? "error";
        this.retryAt = str(problem.retryAt);
        this.retryAfterMs = retryAfterMs;
        this.problem = problem;
    }
}
export class NetworkError extends Error {
}
export class Api {
    #base;
    #key;
    #fetch;
    #timeoutMs;
    constructor(options) {
        this.#base = options.baseUrl.replace(/\/+$/, "") + "/api/v1";
        this.#key = options.key;
        this.#fetch = options.fetch;
        this.#timeoutMs = options.requestTimeoutMs ?? 30_000;
    }
    get(path, signal) {
        return this.#send("GET", path, { signal });
    }
    post(path, options = {}) {
        return this.#send("POST", path, options);
    }
    async #send(method, path, options) {
        const headers = {
            Authorization: `Bearer ${this.#key}`,
            Accept: "application/json, application/problem+json",
            "User-Agent": USER_AGENT,
        };
        if (options.body !== undefined)
            headers["Content-Type"] = "application/json";
        if (options.idempotencyKey !== undefined)
            headers["Idempotency-Key"] = options.idempotencyKey;
        const timeout = AbortSignal.timeout(this.#timeoutMs);
        const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
        let response;
        let text;
        try {
            response = await this.#fetch(this.#base + path, {
                method,
                headers,
                body: options.body === undefined ? undefined : JSON.stringify(options.body),
                signal,
            });
            text = await response.text();
        }
        catch (error) {
            if (options.signal?.aborted)
                throw error;
            if (timeout.aborted) {
                throw new NetworkError(`Belay did not answer within ${Math.round(this.#timeoutMs / 1000)} seconds.`);
            }
            throw new NetworkError(`Could not reach Belay at ${this.#base}: ${describe(error)}.`);
        }
        const body = parseBody(text);
        if (response.ok)
            return body ?? {};
        throw new ApiError(response.status, body ?? {}, retryAfter(response.headers.get("retry-after")));
    }
}
export function isTransient(error) {
    if (error instanceof NetworkError)
        return true;
    if (error instanceof ApiError)
        return error.status >= 500 || error.code === "too_many_requests";
    return false;
}
export function retryDelay(error, backoffMs) {
    if (error instanceof ApiError && error.retryAfterMs !== undefined)
        return Math.min(error.retryAfterMs, 60_000);
    return backoffMs;
}
export function kindOf(id) {
    if (/^batch-/i.test(id))
        return "batch";
    if (/^run-/i.test(id))
        return "run";
    return undefined;
}
export function resourcePath(kind, id) {
    return `/${kind === "batch" ? "batches" : "runs"}/${encodeURIComponent(id)}`;
}
function parseBody(text) {
    if (text.trim() === "")
        return undefined;
    try {
        return obj(JSON.parse(text));
    }
    catch {
        return undefined;
    }
}
// Retry-After is either a number of seconds or an HTTP date.
function retryAfter(header) {
    if (header === null)
        return undefined;
    const seconds = Number(header);
    if (Number.isFinite(seconds) && seconds >= 0)
        return seconds * 1000;
    const date = Date.parse(header);
    return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now());
}
// fetch reports most failures as "fetch failed" and keeps the real reason in `cause`.
function describe(error) {
    if (!(error instanceof Error))
        return String(error);
    const cause = error.cause;
    return cause instanceof Error && cause.message ? cause.message : error.message;
}
// Lenient readers for response members: a value of the wrong type reads as absent.
export function str(value) {
    return typeof value === "string" && value !== "" ? value : undefined;
}
export function num(value) {
    return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}
export function obj(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value : undefined;
}
export function arr(value) {
    return Array.isArray(value) ? value.map(obj).filter((v) => v !== undefined) : [];
}
