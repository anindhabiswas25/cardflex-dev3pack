"use client";
import { useEffect } from "react";
import { ORIENT_SCRIPT } from "@/lib/viewport";

/** A 404 from the server has no page head, and scripts React adds in the browser don't run: start the phone layout here. */
export function Reorient() {
  useEffect(() => {
    const s = document.createElement("script");
    s.textContent = ORIENT_SCRIPT;
    document.head.append(s);
  }, []);
  return null;
}
