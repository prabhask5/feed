import { type Metadata } from "next";
import { SCREENS, type Screen } from "@/components/design/look";
import { ScreenView } from "@/components/design/screen-view";

export const dynamicParams = false;
export const generateStaticParams = () => Object.keys(SCREENS).map((screen) => ({ screen }));

export async function generateMetadata({
  params,
}: {
  params: Promise<{ screen: Screen }>;
}): Promise<Metadata> {
  return { title: `Feed — ${SCREENS[(await params).screen]}` };
}

export default async function Page({ params }: { params: Promise<{ screen: Screen }> }) {
  return <ScreenView screen={(await params).screen} />;
}
