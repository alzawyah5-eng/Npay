export type Account = {
  id: string;
  name: string;
  agentCode?: string;
  email: string;
  role: "admin" | "agent";
};

export async function adminRequest<T>(
  path: string,
  body?: object,
  signal?: AbortSignal,
): Promise<T> {
  if (body === undefined && signal) {
    // Let a view that unmounts in this render cancel its read before dispatch.
    await Promise.resolve();
    signal.throwIfAborted();
  }
  const mutation: RequestInit =
    body === undefined
      ? { method: "GET" }
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        };
  const response = await fetch("/v1/admin/" + path, {
    ...mutation,
    credentials: "same-origin",
    cache: "no-store",
    signal,
  });
  const data = await response.json().catch(() => null);
  if (response.status === 401 && path !== "me" && path !== "login")
    window.dispatchEvent(new Event("npay:session-expired"));
  if (
    response.status === 403 &&
    data?.code === "ADMIN_CONFIRMATION_FAILED" &&
    /^agent-access\/[a-f\d-]{36}\/(issue|revoke)$/i.test(path)
  )
    throw Object.assign(
      new Error("Administrator password confirmation failed."),
      { status: 403, code: data.code },
    );
  if (response.status === 403 && !path.startsWith("workspace/"))
    throw Object.assign(new Error("Access denied."), { status: 403 });
  if (response.status === 413)
    throw Object.assign(new Error("The upload exceeds the request size limit. Use files of up to 2 MiB each."), { status: 413 });
  if (!response.ok)
    throw Object.assign(
      new Error(
        typeof data?.message === "string"
          ? data.message
          : "Could not reach Npay.",
      ),
      { status: response.status },
    );
  if (data === null)
    throw new Error("The administrator API returned an unreadable response.");
  return data as T;
}
