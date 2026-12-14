import { projectId } from "./project.js";

// A detached server from a pre-map session can still own the usual port after
// an upgrade. Both clients must agree on the same server until it exits.
export async function studioPort(explicit?: string) {
  if (explicit) return Number(explicit);
  const probe = async (port: number) => {
    const response = await fetch("http://127.0.0.1:" + port + "/api/workspace", {
      redirect: "error",
      signal: AbortSignal.timeout(800),
    }).catch(() => null);
    const info = await response?.json().catch(() => null);
    return info?.buildmc === 1 && info.projectId === projectId() ? info : null;
  };
  const standard = await probe(4317);
  if (standard) return standard.maps === 1 ? 4317 : 4318;
  return (await probe(4318))?.maps === 1 ? 4318 : 4317;
}
