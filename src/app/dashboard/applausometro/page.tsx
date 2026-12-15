import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import ApplausometroStaff from "@/components/applausometro/ApplausometroStaff";
import { noIndexMetadata } from "@/app/seo";

export const metadata: Metadata = noIndexMetadata("Applausometro");

export default function ApplausometroPage() {
  return (
    <main className="min-h-screen text-white p-5 md:p-10">
      <div className="mx-auto max-w-6xl">
        <Link className="mb-8 inline-flex items-center gap-2 text-zinc-400" href="/dashboard">
          <ChevronLeft size={18} /> Gestionale
        </Link>
        <p className="text-xs uppercase tracking-widest text-[#ff914d]">
          Area Staff / Applausometro
        </p>
        <h1 className="mt-3 text-3xl font-bold">Applausometro</h1>
        <p className="mb-8 mt-3 max-w-3xl text-zinc-400">
          Misura gli applausi del pubblico, confronta i concorrenti e proietta la classifica.
          Il punteggio va da 0 a 100: 70% media energetica, 30% picco.
        </p>
        <ApplausometroStaff />
      </div>
    </main>
  );
}
