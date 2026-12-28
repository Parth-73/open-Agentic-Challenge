import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { TopBar } from "../TopBar";
import { SidebarControls } from "../SidebarControls";
import { NodeInspectorPanel } from "../NodeInspectorPanel";
import { ByokModal } from "../ByokModal";
import { PeerExplorerModal } from "../PeerExplorerModal";
import type { ByokConfig } from "../../runtime/byok";
import type { AgentDagNode } from "../../types/dag";
import { DAG_TEMPLATES } from "../../data/templates";

const byok: ByokConfig = {
  provider: "openai",
  apiKey: "sk-test",
  baseUrl: "https://api.example.test/v1",
  model: "gpt-4o-mini",
};

const NODE: AgentDagNode = {
  id: "a",
  type: "causal_agent",
  position: { x: 0, y: 0 },
  data: {
    label: "Analyze",
    kind: "causal_agent",
    instructions: "do it",
    status: "idle",
  },
};

describe("responsive workbench layout", () => {
  it("renders a compact top bar with mobile sidebar toggle, overflow menu, and persistent run action", () => {
    const html = renderToStaticMarkup(
      <TopBar
        byok={byok}
        isRunning={false}
        watchMode={false}
        sidebarOpen={false}
        onToggleSidebar={vi.fn()}
        onToggleWatch={vi.fn()}
        onExportBundle={vi.fn()}
        onExportWorkspace={vi.fn()}
        onOpenByok={vi.fn()}
        onOpenPeerExplorer={vi.fn()}
        onShare={vi.fn(async () => true)}
        onRun={vi.fn()}
        onCancelRun={vi.fn()}
      />
    );
    expect(html).toContain('aria-label="Open workflow sidebar"');
    expect(html).toContain("lg:hidden");
    expect(html).toContain('aria-label="More actions"');
    expect(html).toContain("2xl:hidden");
    expect(html).toContain("hidden 2xl:flex");
    expect(html).toContain("Run in Browser");
    expect(html).toContain("Run");
  });

  it("renders the sidebar as an off-canvas drawer below lg and a static column at lg+", () => {
    const closed = renderToStaticMarkup(
      <SidebarControls
        templates={DAG_TEMPLATES}
        activeDagId={DAG_TEMPLATES[0].id}
        isGenerating={false}
        open={false}
        onClose={vi.fn()}
        onSelectTemplate={vi.fn()}
        onGenerateDag={vi.fn()}
        onAddPeerSite={vi.fn()}
        onImportBundle={vi.fn(() => ({ ok: true }))}
      />
    );
    expect(closed).toContain("fixed inset-y-0 left-0");
    expect(closed).toContain("-translate-x-full");
    expect(closed).toContain("lg:static");
    expect(closed).toContain("lg:col-span-3");
    expect(closed).toContain("lg:translate-x-0");

    const open = renderToStaticMarkup(
      <SidebarControls
        templates={DAG_TEMPLATES}
        activeDagId={DAG_TEMPLATES[0].id}
        isGenerating={false}
        open
        onClose={vi.fn()}
        onSelectTemplate={vi.fn()}
        onGenerateDag={vi.fn()}
        onAddPeerSite={vi.fn()}
        onImportBundle={vi.fn(() => ({ ok: true }))}
      />
    );
    expect(open).toContain("translate-x-0");
    expect(open).toContain('aria-label="Close workflow sidebar"');
  });

  it("renders the node inspector as a responsive overlay on mobile and a docked panel on md+", () => {
    const html = renderToStaticMarkup(
      <NodeInspectorPanel
        node={NODE}
        onChange={vi.fn()}
        onDuplicate={vi.fn()}
        onDelete={vi.fn()}
        onClose={vi.fn()}
      />
    );
    expect(html).toContain("absolute inset-y-0 right-0");
    expect(html).toContain("w-[min(20rem,calc(100vw-1rem))]");
    expect(html).toContain("md:static");
    expect(html).toContain("md:w-72");
  });

  it("constrains modals to the dynamic viewport with scrollable bodies and wrapped controls", () => {
    const byokHtml = renderToStaticMarkup(
      <ByokModal config={byok} onSave={vi.fn()} onClose={vi.fn()} />
    );
    expect(byokHtml).toContain('role="dialog"');
    expect(byokHtml).toContain("max-h-[calc(100dvh-1rem)]");
    expect(byokHtml).toContain("overflow-y-auto");
    expect(byokHtml).toContain("flex-wrap");

    const peerHtml = renderToStaticMarkup(
      <PeerExplorerModal
        byok={byok}
        currentDag={DAG_TEMPLATES[0]}
        onImportNetwork={vi.fn(() => true)}
        onClose={vi.fn()}
      />
    );
    expect(peerHtml).toContain('role="dialog"');
    expect(peerHtml).toContain("max-w-2xl");
    expect(peerHtml).toContain("flex-col sm:flex-row");
    expect(peerHtml).toContain("overflow-y-auto");
  });
});
