import { type Metadata } from "next";
import { DIRECTIONS, SCREENS, type Screen } from "@/components/design/directions";
import { ScreenView } from "@/components/design/screen-view";

export const dynamicParams = false;
export const generateStaticParams = () => Object.keys(SCREENS).map((screen) => ({ screen }));

export async function generateMetadata({
  params,
}: {
  params: Promise<{ screen: Screen }>;
}): Promise<Metadata> {
  return { title: `${DIRECTIONS.a.name} — ${SCREENS[(await params).screen]}` };
}

export default async function Page({ params }: { params: Promise<{ screen: Screen }> }) {
  return <ScreenView direction="a" screen={(await params).screen} />;
}
