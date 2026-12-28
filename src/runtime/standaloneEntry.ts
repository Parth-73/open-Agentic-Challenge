import { runAgentNetwork } from "./networkRuntime";

interface OpenAgenticRuntimeGlobal {
  OpenAgenticRuntime?: {
    runAgentNetwork: typeof runAgentNetwork;
  };
}

if (typeof window !== "undefined") {
  (window as unknown as OpenAgenticRuntimeGlobal).OpenAgenticRuntime = { runAgentNetwork };
}
