import type { Metadata } from "next";
import { SignIn } from "@/components/edition/sign-in";

export const metadata: Metadata = { title: "Feed — Sign in" };

export default function Page() {
  return (
    <main className="stage">
      <SignIn />
    </main>
  );
}
