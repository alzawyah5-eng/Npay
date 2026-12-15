const storageKey = "npay.agent-onboarding.v1";

export const emptyFields = {
  name: "",
  email: "",
  mobile: "",
  nationality: "",
  emiratesId: "",
  idExpiry: "",
  address: "",
  company: "",
  licenseNumber: "",
  licenseExpiry: "",
  businessAddress: "",
};
export type AgentField = keyof typeof emptyFields;
export type AgentDraft = { fields: typeof emptyFields; step: number };
export const newAgentDraft = (): AgentDraft => ({
  fields: { ...emptyFields },
  step: 0,
});

export function clearAgentDraft() {
  try {
    sessionStorage.removeItem(storageKey);
  } catch {
    /* Storage may be disabled. */
  }
}

export function loadAgentDraft(owner: string): AgentDraft | null {
  try {
    const raw = sessionStorage.getItem(storageKey);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    if (
      saved.owner !== owner ||
      !Number.isFinite(saved.until) ||
      saved.until <= Date.now() ||
      !Number.isInteger(saved.step) ||
      saved.step < 0 ||
      saved.step > 3
    ) {
      clearAgentDraft();
      return null;
    }
    const draft = newAgentDraft();
    for (const key of Object.keys(emptyFields) as AgentField[]) {
      if (typeof saved.fields[key] !== "string") throw Error("Invalid draft");
      draft.fields[key] = saved.fields[key];
    }
    // File selections belong to the live document and must be renewed after reload.
    draft.step = Math.min(saved.step, 2);
    return draft;
  } catch {
    clearAgentDraft();
    return null;
  }
}

export function saveAgentDraft(owner: string, draft: AgentDraft) {
  try {
    sessionStorage.setItem(
      storageKey,
      JSON.stringify({
        owner,
        until: Date.now() + 8 * 60 * 60 * 1000,
        ...draft,
      }),
    );
  } catch {
    /* Keep the live form usable when browser storage is unavailable. */
  }
}
