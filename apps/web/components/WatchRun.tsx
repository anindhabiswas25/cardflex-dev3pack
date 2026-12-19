"use client";
// Resolves a Byte run to its world, then shows that world's table with the
// run's agent at the front.
import { useEffect, useState } from "react";
import { fetchRun } from "@/lib/arena";
import { WatchTable } from "./WatchTable";

/** `watchKey` = the run's secret from Byte's stream URL (`?k=`): shows its own cards once it has seen them. */
export function WatchRun({ runId, watchKey }: { runId: string; watchKey?: string | null }) {
  const [run, setRun] = useState<{ world: string; callsign: string } | null | undefined>(undefined);
  useEffect(() => {
    let off = false;
    const go = async () => {
      const r = await fetchRun(runId);
      if (!off) setRun(r ? { world: r.world, callsign: r.callsign } : null);
      if (!r && !off) setTimeout(go, 3_000); // the run may be seconds old
    };
    go();
    return () => { off = true; };
  }, [runId]);
  return <WatchTable world={run ? run.world : run === null ? "__none__" : null} focus={run?.callsign ?? null} runId={runId} watchKey={watchKey ?? null} />;
}
