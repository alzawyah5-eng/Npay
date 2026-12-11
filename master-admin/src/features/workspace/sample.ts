import type { Transfer } from "./model";
export const sampleDay = "2026-11-30T12:00:00Z";
export const operator = "Demo reviewer";
export type Agent = {
  id: string;
  name: string;
  email: string;
  area: string;
  state: string;
  available: string;
  reserved: string;
};
export type Request = {
  id: string;
  agent: string;
  minor: string;
  state: string;
  maker: string;
  at: string;
  reason: string;
  recovery?: boolean;
};
export type Customer = {
  id: string;
  name: string;
  agent: string;
  state: string;
  mismatch: boolean;
  at: string;
};
export type Event = {
  id: string;
  what: string;
  ref: string;
  at: string;
  actor: string;
};
export type Sample = {
  agents: Agent[];
  requests: Request[];
  customers: Customer[];
  events: Event[];
  transfers: Transfer[];
  treasury: string;
  hold: string;
  policy: string;
  policyMaker: string;
  version: number;
  fee: string;
  draftFee: string;
  commissions: string;
  makerSession: boolean;
};
const names = [
  "Harbor Exchange",
  "Oasis Remit",
  "Palm Trading",
  "Creek Services",
  "Al Noor Exchange",
];
export function initialSample(): Sample {
  const agents = names.map((name, i) => ({
    id: "AG-00" + (11 + i),
    name,
    email: "operator" + (i + 1) + "@example.invalid",
    area: ["Dubai", "Sharjah", "Abu Dhabi", "Ajman", "Dubai"][i],
    state: i === 4 ? "Suspended" : "Active",
    available: ["1250000", "820000", "675000", "450000", "0"][i],
    reserved: i === 2 ? "10500" : i === 1 ? "25500" : "0",
  }));
  const transfers: Transfer[] = [
    "Completed",
    "Outcome unknown",
    "Processing",
    "Completed",
    "Completed",
    "Completed",
    "Completed",
    "Completed",
    "Completed",
    "Completed",
    "Completed",
    "Completed",
  ].map((state, i) => ({
    id: "TR-2026-" + (8324 - i),
    agent: agents[i % 4].id,
    route: i % 2 ? "Philippines · GCash" : "Bangladesh · bKash",
    state,
    at: new Date(
      Date.parse(sampleDay) -
        [0, 2, 3, 22, 26, 27, 50, 73, 74, 75, 96, 144][i] * 3600000,
    ).toISOString(),
    source: i === 1 ? "AED 250.00" : "AED 100.00",
    receive: i % 2 ? "PHP 3,700.00" : "BDT 3,270.00",
    fee: "AED 5.00",
    reserved: state === "Outcome unknown" ? "AED 255.00" : undefined,
  }));
  return {
    agents,
    transfers,
    treasury: "4200000",
    hold: "Open",
    policy: "Draft",
    policyMaker: "Demo maker",
    version: 1,
    fee: "500",
    draftFee: "600",
    commissions: "Accrued",
    makerSession: true,
    requests: [
      {
        id: "TU-0042",
        agent: agents[0].id,
        minor: "250000",
        state: "Requested",
        maker: "Demo maker",
        at: sampleDay,
        reason: "Weekly allocation",
      },
      {
        id: "TU-0041",
        agent: agents[1].id,
        minor: "150000",
        state: "Approved",
        maker: "Demo maker",
        at: "2026-11-29T09:20:00Z",
        reason: "Branch capacity",
      },
    ],
    customers: ["Demo customer A", "Demo customer B", "Demo customer C"].map(
      (name, i) => ({
        id: "UIN-00" + (31 + i),
        agent: agents[i].id,
        name,
        state: i === 2 ? "Approved" : "Submitted",
        mismatch: i === 1,
        at: sampleDay,
      }),
    ),
    events: [
      {
        id: "JE-001",
        what: "Opening capacity recorded",
        ref: "DEMO-OPEN-01",
        at: sampleDay,
        actor: "Demo maker",
      },
    ],
  };
}
export function audit(state: Sample, what: string, ref: string): Sample {
  return {
    ...state,
    events: [
      {
        id: crypto.randomUUID(),
        what,
        ref,
        at: new Date().toISOString(),
        actor: operator,
      },
      ...state.events,
    ],
  };
}
export function decideFunding(
  state: Sample,
  id: string,
  action: "approve" | "reject" | "post",
  reason = "",
) {
  const row = state.requests.find((r) => r.id === id),
    agent = state.agents.find((a) => a.id === row?.agent);
  if (!row || !agent || agent.state !== "Active") return state;
  const post = action === "post";
  const delta = BigInt(row.minor) * (row.recovery ? -1n : 1n);
  if (
    post
      ? row.state !== "Approved" ||
        (row.recovery
          ? BigInt(row.minor) > BigInt(agent.available)
          : BigInt(row.minor) > BigInt(state.treasury))
      : row.state !== "Requested" ||
        row.maker === operator ||
        (action === "reject" && !reason.trim())
  )
    return state;
  const next = post ? "Posted" : action === "approve" ? "Approved" : "Rejected";
  return audit(
    {
      ...state,
      treasury: post
        ? (BigInt(state.treasury) - delta).toString()
        : state.treasury,
      agents: state.agents.map((a) =>
        a.id === agent.id && post
          ? { ...a, available: (BigInt(a.available) + delta).toString() }
          : a,
      ),
      requests: state.requests.map((r) =>
        r.id === id
          ? { ...r, state: next, reason: reason.trim() || r.reason }
          : r,
      ),
    },
    next,
    row.id,
  );
}
