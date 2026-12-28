import type { AgentDagSpec } from "../types/dag";
import { layoutDagNodes } from "../utils/layoutDag";

export interface TemplatePreset extends AgentDagSpec {
  sampleInput: string;
}

const RAW_TEMPLATES: TemplatePreset[] = [
  {
    id: "causal-watcher",
    name: "Market & Event Causal Watcher",
    description:
      "Tracks public news/events, analyzes 1st & 2nd-order consequences, and updates predictions in-browser.",
    sampleInput:
      "New semiconductor export restrictions announced; assess 1st and 2nd-order impact on NVDA, TSMC, and cloud GPU pricing.",
    nodes: [
      {
        id: "event_intake",
        type: "trigger",
        position: { x: 0, y: 0 },
        data: {
          label: "Public Event Intake",
          kind: "trigger",
          instructions:
            "Extract key facts, entities, and affected sectors from the incoming news or market event.",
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
            "Analyze immediate 1st-order consequences on directly exposed stocks, commodities, or prices.",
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
            "Synthesize directional outlook (bullish/bearish/neutral), confidence, and top 3 actionable takeaways.",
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
    sampleInput:
      "Need a 3D printer, CNC machine, and GPU workstation for a 5-day robotics prototype under $1,200 total.",
    nodes: [
      {
        id: "requirement_parser",
        type: "causal_agent",
        position: { x: 0, y: 0 },
        data: {
          label: "Requirement Parser",
          kind: "causal_agent",
          instructions:
            "Convert the natural-language request into structured equipment specs, budget, and schedule constraints.",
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
            "Verify budget, location, and policy compatibility before confirming any reservation.",
          gateApproved: true,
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
            "Rank compatible providers and present a consolidated reservation schedule for approval.",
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
  {
    id: "price-tracker",
    name: "Flight & Rent Price Watcher",
    description:
      "Monitors route fares or neighborhood rent trends and flags optimal booking or lease windows.",
    sampleInput:
      "Track round-trip flights BLR -> SFO in March and 1BR rent trends in Austin TX; alert on >10% drops.",
    nodes: [
      {
        id: "signal_fetch",
        type: "data_fetch",
        position: { x: 0, y: 0 },
        data: {
          label: "Price & Listing Intake",
          kind: "data_fetch",
          instructions:
            "Normalize incoming fare quotes or neighborhood rent listings into comparable price points.",
          status: "idle",
        },
      },
      {
        id: "trend_analyzer",
        type: "causal_agent",
        position: { x: 0, y: 0 },
        data: {
          label: "Trend & Seasonality Agent",
          kind: "causal_agent",
          instructions:
            "Compare current prices against seasonal baselines and identify demand drivers.",
          status: "idle",
        },
      },
      {
        id: "alert_summary",
        type: "output",
        position: { x: 0, y: 0 },
        data: {
          label: "Buy / Wait Recommendation",
          kind: "output",
          instructions:
            "Output a clear buy/wait recommendation, target price threshold, and risk notes.",
          status: "idle",
        },
      },
    ],
    edges: [
      { id: "p1", source: "signal_fetch", target: "trend_analyzer", label: "quotes" },
      { id: "p2", source: "trend_analyzer", target: "alert_summary", label: "signal" },
    ],
  },
];

export const DAG_TEMPLATES: TemplatePreset[] = RAW_TEMPLATES.map((tpl) => ({
  ...tpl,
  nodes: layoutDagNodes(tpl.nodes, tpl.edges),
}));
