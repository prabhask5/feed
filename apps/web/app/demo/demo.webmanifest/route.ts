import { manifestOf } from "@/lib/pwa/manifest";

export const dynamic = "force-static";
export const GET = () => manifestOf("Feed demo", "/demo");
