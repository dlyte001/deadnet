import { memo, useEffect, useState, type ReactNode } from "react";
import { Background, BaseEdge, Controls, Handle, Position, getBezierPath, useNodesInitialized, useReactFlow, useNodesState, type EdgeProps, type Node, type NodeProps } from "@xyflow/react";
import { RadioTower, Server, Smartphone } from "lucide-react";

export type NetworkNode = Node<{
  label: string; detail: string; kind: "server" | "device" | "simulated";
  enabled: boolean; active?: boolean; endpoint?: string;
}, "network">;

export const NetworkNodeView = memo(function NetworkNodeView({ data, selected }: NodeProps<NetworkNode>) {
  const Icon = data.kind === "server" ? Server : data.kind === "device" ? Smartphone : RadioTower;
  return <div className={`network-node ${data.kind === "simulated" ? "simulation-node" : "real-node"} ${data.enabled ? "node-online" : "node-offline"} ${selected ? "node-selected" : ""} ${data.active ? "node-transmitting" : ""}`}>
    <Handle type="target" position={Position.Left} isConnectable={data.kind === "simulated"} />
    <div className="mb-2 flex items-center gap-2"><Icon aria-hidden className="h-5 w-5" /><span title={data.label} className="min-w-0 flex-1 truncate font-mono text-sm font-bold">{data.label}</span><span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${data.enabled ? "bg-connected" : "bg-emergency"}`} /></div>
    <p className="truncate font-mono text-[11px] text-slate-300" title={data.detail}>{data.detail}</p>
    <p className="mt-2 text-[10px] uppercase tracking-[0.1em] text-slate-300">{data.kind === "simulated" ? "Simulated node" : data.kind === "server" ? "Real server" : "Authenticated device"} · {data.enabled ? "Connected" : data.kind === "simulated" ? "Disabled" : "Unverified"}</p>
    {data.endpoint && <span className="mt-1 block text-[10px] text-primary">{data.endpoint}</span>}
    <Handle type="source" position={Position.Right} isConnectable={data.kind === "simulated"} />
  </div>;
});
export const networkNodeTypes = { network: NetworkNodeView };

export function SimulatedPacketEdge(props: EdgeProps) {
  const [path] = getBezierPath(props);
  const reverse = props.data?.reverse === true;
  const [packetPath] = getBezierPath(reverse ? { sourceX: props.targetX, sourceY: props.targetY, targetX: props.sourceX, targetY: props.sourceY, sourcePosition: props.targetPosition, targetPosition: props.sourcePosition } : props);
  return <>
    <BaseEdge id={props.id} path={path} style={props.style} interactionWidth={24} label="simulated" labelStyle={{ fill: "#94a3b8", fontSize: 9 }} labelBgStyle={{ fill: "#0B0F14" }} labelX={getBezierPath(props)[1]} labelY={getBezierPath(props)[2]} />
    {props.data?.playing === true && <circle r="5" fill="#FF7849" className="simulated-packet"><title>Simulated message hop</title><animateMotion key={String(props.data?.playbackKey)} dur="0.6s" path={packetPath} fill="freeze" /></circle>}
  </>;
}
export const simulationEdgeTypes = { packet: SimulatedPacketEdge };

/** Retain React Flow's measured dimensions across controlled model updates. */
export function useMeasuredNodes(models: NetworkNode[]) {
  const [nodes, setNodes, onNodesChange] = useNodesState<NetworkNode>(models);
  useEffect(() => {
    setNodes((previous) => models.map((model) => ({ ...previous.find((n) => n.id === model.id), ...model })));
  }, [models, setNodes]);
  return [nodes, onNodesChange] as const;
}

export function GraphChrome({ children, fitKey }: { children?: ReactNode; fitKey?: string }) {
  const initialized = useNodesInitialized();
  const { fitView } = useReactFlow();
  useEffect(() => {
    if (!initialized) return;
    const frame = requestAnimationFrame(() => { void fitView({ padding: "32px", maxZoom: 1, duration: 0 }); });
    return () => cancelAnimationFrame(frame);
  }, [fitKey, initialized, fitView]);
  return <><Background color="#263243" gap={24} size={1} /><Controls showInteractive={false} position="bottom-left" />{children}</>;
}
export function NetworkMetric({ label, value, tone = "" }: { label: string; value: ReactNode; tone?: string }) {
  return <div className="min-w-0 rounded border border-slate-800 bg-surface p-2 sm:p-3"><p className="mb-1 sm:mb-2 text-[10px] uppercase tracking-wider text-slate-400">{label}</p><p className={`break-words font-mono text-base sm:text-xl font-bold ${tone || "text-slate-100"}`}>{value}</p></div>;
}
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
  useEffect(() => {
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!media) return;
    const change = () => setReduced(media.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);
  return reduced;
}
