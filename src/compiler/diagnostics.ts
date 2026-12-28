import type { AgentDagNode, AgentDagSpec } from "../types/dag";

export type DiagnosticSeverity = "error" | "warning" | "info";

export interface DagDiagnostic {
  code: string;
  severity: DiagnosticSeverity;
  message: string;
  nodeIds?: string[];
}

export interface DagDiagnosticsSummary {
  nodeCount: number;
  edgeCount: number;
  rootCount: number;
  sinkCount: number;
  maxDepth: number;
  criticalPath: string[];
  estimatedLlmCalls: number;
}

export interface DagDiagnostics {
  diagnostics: DagDiagnostic[];
  errors: number;
  warnings: number;
  infos: number;
  summary: DagDiagnosticsSummary;
}

function clampRetries(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(3, Math.max(0, Math.floor(value)))
    : 0;
}

function loopIterations(node: AgentDagNode): number {
  if (node.data.kind !== "loop") return 1;
  const raw = node.data.maxIterations ?? 2;
  return typeof raw === "number" && Number.isFinite(raw)
    ? Math.min(5, Math.max(1, Math.round(raw)))
    : 2;
}

/**
 * Static graph diagnostics for a DAG: cycle/unreachable checks, structural
 * warnings (dead ends, isolated nodes, unapproved gates, missing output),
 * fan-out/retry advisories, critical path, and a worst-case LLM call estimate
 * that accounts for loop iterations, retries, and blocked gate subtrees.
 */
export function analyzeDag(dag: AgentDagSpec): DagDiagnostics {
  const diagnostics: DagDiagnostic[] = [];
  const nodes = dag.nodes;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const edges = dag.edges.filter(
    (e) => e.source !== e.target && byId.has(e.source) && byId.has(e.target)
  );

  const adj = new Map<string, string[]>();
  const indegree = new Map<string, number>();
  const outdegree = new Map<string, number>();
  for (const node of nodes) {
    adj.set(node.id, []);
    indegree.set(node.id, 0);
    outdegree.set(node.id, 0);
  }
  for (const edge of edges) {
    adj.get(edge.source)!.push(edge.target);
    indegree.set(edge.target, (indegree.get(edge.target) ?? 0) + 1);
    outdegree.set(edge.source, (outdegree.get(edge.source) ?? 0) + 1);
  }

  const roots = nodes.filter((n) => (indegree.get(n.id) ?? 0) === 0);
  const sinks = nodes.filter((n) => (outdegree.get(n.id) ?? 0) === 0);

  // Kahn topological order simultaneously identifies cycles.
  const remainingIndegree = new Map(indegree);
  const queue = roots.map((n) => n.id);
  const topo: string[] = [];
  while (queue.length > 0) {
    const id = queue.shift()!;
    topo.push(id);
    for (const next of adj.get(id) ?? []) {
      const deg = (remainingIndegree.get(next) ?? 0) - 1;
      remainingIndegree.set(next, deg);
      if (deg === 0) queue.push(next);
    }
  }
  // Identify nodes that actually participate in a cycle (DFS back edges), so
  // downstream nodes blocked by a cycle are not mislabeled as part of it.
  const cycleNodes = new Set<string>();
  const visitState = new Map<string, 1 | 2>();
  const stack: string[] = [];
  const visit = (id: string) => {
    visitState.set(id, 1);
    stack.push(id);
    for (const next of adj.get(id) ?? []) {
      const state = visitState.get(next);
      if (state === undefined) {
        visit(next);
      } else if (state === 1) {
        const start = stack.indexOf(next);
        for (let i = Math.max(0, start); i < stack.length; i++) {
          cycleNodes.add(stack[i]);
        }
      }
    }
    stack.pop();
    visitState.set(id, 2);
  };
  for (const node of nodes) {
    if (visitState.get(node.id) === undefined) visit(node.id);
  }
  const cyclicIds = nodes.filter((n) => cycleNodes.has(n.id)).map((n) => n.id);

  if (nodes.length === 0) {
    diagnostics.push({
      code: "empty_dag",
      severity: "error",
      message: "DAG has no nodes. Add at least one node before running.",
    });
  }

  if (cyclicIds.length > 0) {
    diagnostics.push({
      code: "cycle",
      severity: "error",
      message: `Cycle detected involving ${cyclicIds.length} node(s): ${cyclicIds.join(
        ", "
      )}. Cycles block execution; remove one of the connecting edges.`,
      nodeIds: cyclicIds,
    });
  } else if (nodes.length > 0) {
    // Reachability from roots (only meaningful when acyclic).
    const reachable = new Set<string>();
    const reachQueue = roots.map((n) => n.id);
    while (reachQueue.length > 0) {
      const id = reachQueue.shift()!;
      if (reachable.has(id)) continue;
      reachable.add(id);
      for (const next of adj.get(id) ?? []) {
        if (!reachable.has(next)) reachQueue.push(next);
      }
    }
    const unreachable = nodes.filter((n) => !reachable.has(n.id)).map((n) => n.id);
    if (unreachable.length > 0) {
      diagnostics.push({
        code: "unreachable",
        severity: "warning",
        message: `Unreachable node(s) not connected from any entry point: ${unreachable.join(
          ", "
        )}.`,
        nodeIds: unreachable,
      });
    }
  }

  // Longest path / critical path over the acyclic portion.
  const dist = new Map<string, number>();
  const prev = new Map<string, string>();
  let criticalEnd: string | null = null;
  for (const id of topo) {
    const current = dist.get(id) ?? 1;
    if (!criticalEnd || current > (dist.get(criticalEnd) ?? 0)) criticalEnd = id;
    for (const next of adj.get(id) ?? []) {
      if (current + 1 > (dist.get(next) ?? 0)) {
        dist.set(next, current + 1);
        prev.set(next, id);
      }
    }
  }
  const criticalPath: string[] = [];
  if (criticalEnd) {
    let cursor: string | undefined = criticalEnd;
    while (cursor) {
      criticalPath.unshift(cursor);
      cursor = prev.get(cursor);
    }
  }
  const maxDepth = criticalPath.length;

  if (criticalPath.length >= 2) {
    diagnostics.push({
      code: "critical_path",
      severity: "info",
      message: `Critical path: ${criticalPath
        .map((id) => byId.get(id)?.data.label ?? id)
        .join(" → ")} (${criticalPath.length} nodes). Optimize this chain first to reduce latency.`,
      nodeIds: criticalPath,
    });
  }

  if (nodes.length > 1) {
    for (const node of nodes) {
      const degree = (indegree.get(node.id) ?? 0) + (outdegree.get(node.id) ?? 0);
      if (degree === 0) {
        diagnostics.push({
          code: "isolated_node",
          severity: "warning",
          message: `Node "${node.data.label}" is isolated (no incoming or outgoing edges).`,
          nodeIds: [node.id],
        });
      }
    }
  }

  if (roots.length > 1) {
    diagnostics.push({
      code: "multiple_roots",
      severity: "info",
      message: `${roots.length} entry points will start concurrently: ${roots
        .map((n) => n.data.label)
        .join(", ")}.`,
      nodeIds: roots.map((n) => n.id),
    });
  }

  for (const node of nodes) {
    if (node.data.kind === "gate" && node.data.gateApproved !== true) {
      diagnostics.push({
        code: "gate_unapproved",
        severity: "warning",
        message: `Approval Gate "${node.data.label}" is not approved; execution will stop there and skip its downstream nodes.`,
        nodeIds: [node.id],
      });
    }
  }

  const hasOutput = nodes.some((n) => n.data.kind === "output");
  if (nodes.length > 0 && !hasOutput) {
    diagnostics.push({
      code: "no_output",
      severity: "warning",
      message:
        "DAG has no Output node; final results are only visible in node logs. Consider ending a branch with an Output node.",
    });
  }

  if (nodes.length > 1) {
    for (const node of sinks) {
      if (node.data.kind !== "output") {
        diagnostics.push({
          code: "dead_end",
          severity: "warning",
          message: `Node "${node.data.label}" (${node.data.kind}) is a dead end with no downstream nodes; connect it or make it an Output.`,
          nodeIds: [node.id],
        });
      }
    }
  }

  for (const node of nodes) {
    const out = outdegree.get(node.id) ?? 0;
    if (out > 3) {
      diagnostics.push({
        code: "fan_out",
        severity: "info",
        message: `Node "${node.data.label}" fans out to ${out} downstream nodes; they run concurrently and multiply token usage.`,
        nodeIds: [node.id],
      });
    }
  }

  // Unapproved gates block their entire downstream subtree from running.
  const blocked = new Set<string>();
  for (const gate of nodes) {
    if (gate.data.kind !== "gate" || gate.data.gateApproved === true) continue;
    if (!blocked.has(gate.id)) blocked.add(gate.id);
    const stack = [gate.id];
    while (stack.length > 0) {
      const id = stack.pop()!;
      for (const next of adj.get(id) ?? []) {
        if (blocked.has(next)) continue;
        blocked.add(next);
        stack.push(next);
      }
    }
  }

  let estimatedLlmCalls = 0;
  let retryNodes = 0;
  let roughCallsWithoutRetries = 0;
  for (const node of nodes) {
    if (blocked.has(node.id)) continue;
    const iterations = loopIterations(node);
    const retries = clampRetries(node.data.retries);
    if (retries > 0) retryNodes += 1;
    roughCallsWithoutRetries += iterations;
    estimatedLlmCalls += iterations * (1 + retries);
  }
  if (retryNodes > 0) {
    diagnostics.push({
      code: "retry_amplification",
      severity: "info",
      message: `Retries are enabled on ${retryNodes} node(s): worst-case LLM calls rise from ~${roughCallsWithoutRetries} to ~${estimatedLlmCalls} if every retry is used.`,
      nodeIds: nodes
        .filter((n) => !blocked.has(n.id) && clampRetries(n.data.retries) > 0)
        .map((n) => n.id),
    });
  }

  const severityRank: Record<DiagnosticSeverity, number> = {
    error: 0,
    warning: 1,
    info: 2,
  };
  diagnostics.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);

  return {
    diagnostics,
    errors: diagnostics.filter((d) => d.severity === "error").length,
    warnings: diagnostics.filter((d) => d.severity === "warning").length,
    infos: diagnostics.filter((d) => d.severity === "info").length,
    summary: {
      nodeCount: nodes.length,
      edgeCount: edges.length,
      rootCount: roots.length,
      sinkCount: sinks.length,
      maxDepth,
      criticalPath,
      estimatedLlmCalls,
    },
  };
}
