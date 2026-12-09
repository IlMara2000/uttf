import { Suspense } from "react";
import PassportRegisterForm from "@/components/passport/PassportRegisterForm";

export default function PassportRegistrationPage() {
  return (
    <Suspense fallback={<p className="pp-muted" style={{ padding: 24 }}>Caricamento…</p>}>
      <PassportRegisterForm />
    </Suspense>
  );
}
