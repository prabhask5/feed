import type { Metadata } from "next";
import { SignIn } from "@/components/auth/sign-in";
import { Shell } from "@/components/ui/shell";

export const metadata: Metadata = { title: "Feed — Sign in" };

export default function Page() {
  return (
    <Shell bare>
      <SignIn />
    </Shell>
  );
}
