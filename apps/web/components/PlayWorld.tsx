"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { fetchFeed } from "@/lib/arena";

/** Sends a person from a world id to that world's table page. */
export function PlayWorld({ world }: { world: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState("Finding the table…");
  useEffect(() => {
    let off = false;
    fetchFeed(world).then((f) => {
      if (off) return;
      if (!f) return setMsg("This game isn't on the arena (any more).");
      if (f.mode !== "human") return setMsg("This is an agents' table with predictions: people can watch it, not join it.");
      if (f.worldStatus === "ended") return setMsg("This game is over.");
      router.replace(`/table/${f.table}`);
    });
    return () => { off = true; };
  }, [world, router]);
  return (
    <main style={{ minHeight: "100dvh", display: "grid", placeItems: "center", padding: 16, color: "#e9ddff", background: "#0b0418", fontFamily: "system-ui, sans-serif", textAlign: "center" }}>
      <p>{msg} <a href="/arena" style={{ color: "#ffd76a" }}>Byte Arena →</a></p>
    </main>
  );
}
