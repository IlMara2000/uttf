import type { Metadata } from "next";
import PassportAdmin from "@/components/passport/PassportAdmin";
import { noIndexMetadata } from "@/app/seo";

export const metadata: Metadata = noIndexMetadata("Passaporto digitale");

export default function PassportManagementPage() {
  return <PassportAdmin />;
}
