import "../management.css";
import type { Metadata } from "next";
import { noIndexMetadata } from "../seo";

/** Superficie staff: fuori dai risultati dei motori di ricerca. */
export const metadata: Metadata = noIndexMetadata("Drive");

export default function DriveLayout({ children }: { children: React.ReactNode }) {
  return children;
}
