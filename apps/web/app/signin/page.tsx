import { SignIn } from "@/components/edition/sign-in";
import { DEMO_SCRIPT } from "@/lib/demo/door";

export default function Page() {
  return (
    <main className="stage">
      {/* With demo mode on, this is the demo\'s too. */}
      <script dangerouslySetInnerHTML={{ __html: DEMO_SCRIPT }} />
      <SignIn />
    </main>
  );
}
