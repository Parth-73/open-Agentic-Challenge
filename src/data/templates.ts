import type { AgentDagSpec } from "../types/dag";
import { layoutDagNodes } from "../utils/layoutDag";

const RAW_TEMPLATES: AgentDagSpec[] = [
  {
    id: "causal-watcher",
    name: "Live Event & Causal Market Tracker",
    description:
      "Tracks public events, computes 1st & 2nd-order impacts, and updates predictions in the browser.",
    nodes: [
      {
        id: "event_intake",
        type: "trigger",
        position: { x: 0, y: 0 },
        data: {
          label: "Public Event Intake",
          kind: "trigger",
          instructions:
            "Gather the latest public news, geopolitical events, or price signals for the user's target topic.",
          status: "idle",
        },
      },
      {
        id: "first_order_analyzer",
        type: "causal_agent",
        position: { x: 0, y: 0 },
        data: {
          label: "1st-Order Impact Agent",
          kind: "causal_agent",
          instructions:
            "Analyze immediate 1st-order consequences on the target stock, flight route, or rent market.",
          status: "idle",
        },
      },
      {
        id: "second_order_analyzer",
        type: "causal_agent",
        position: { x: 0, y: 0 },
        data: {
          label: "2nd-Order Ripple Agent",
          kind: "causal_agent",
          instructions:
            "Infer 2nd-order supply-chain, competitor, and regional ripple effects from the 1st-order analysis.",
          status: "idle",
        },
      },
      {
        id: "dashboard_output",
        type: "output",
        position: { x: 0, y: 0 },
        data: {
          label: "Causal Prediction Summary",
          kind: "output",
          instructions:
            "Synthesize confidence score, direction (bullish/bearish/neutral), and key drivers for the dashboard.",
          status: "idle",
        },
      },
    ],
    edges: [
      { id: "e1", source: "event_intake", target: "first_order_analyzer", label: "events" },
      { id: "e2", source: "first_order_analyzer", target: "second_order_analyzer", label: "1st-order" },
      { id: "e3", source: "second_order_analyzer", target: "dashboard_output", label: "2nd-order" },
    ],
  },
  {
    id: "resource-os",
    name: "ResourceOS Coordinator",
    description:
      "Discovers and coordinates independent agentic resource-provider websites via their agent-manifest.json.",
    nodes: [
      {
        id: "requirement_parser",
        type: "causal_agent",
        position: { x: 0, y: 0 },
        data: {
          label: "Requirement Parser",
          kind: "causal_agent",
          instructions:
            "Convert the user's natural-language request into required equipment, budget, and schedule constraints.",
          status: "idle",
        },
      },
      {
        id: "peer_provider_query",
        type: "peer_agentic_site",
        position: { x: 0, y: 0 },
        data: {
          label: "Peer Agentic Site Query",
          kind: "peer_agentic_site",
          peerManifestUrl: "/agent-manifest.json",
          instructions:
            "Discover capabilities from a peer site's agent-manifest.json and check resource availability.",
          status: "idle",
        },
      },
      {
        id: "approval_gate",
        type: "gate",
        position: { x: 0, y: 0 },
        data: {
          label: "Human Approval Gate",
          kind: "gate",
          instructions:
            "Verify budget and policy compatibility before confirming any reservation.",
          status: "idle",
        },
      },
      {
        id: "proposal_builder",
        type: "output",
        position: { x: 0, y: 0 },
        data: {
          label: "Consolidated Proposal",
          kind: "output",
          instructions:
            "Produce a ranked reservation plan across matching providers.",
          status: "idle",
        },
      },
    ],
    edges: [
      { id: "r1", source: "requirement_parser", target: "peer_provider_query", label: "specs" },
      { id: "r2", source: "peer_provider_query", target: "approval_gate", label: "quotes" },
      { id: "r3", source: "approval_gate", target: "proposal_builder", label: "approved" },
    ],
  },
];

export const DAG_TEMPLATES: AgentDagSpec[] = RAW_TEMPLATES.map((tpl) => ({
  ...tpl,
  nodes: layoutDagNodes(tpl.nodes, tpl.edges),
}));
