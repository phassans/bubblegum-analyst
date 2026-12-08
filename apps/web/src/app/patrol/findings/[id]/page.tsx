import type { Metadata } from "next";
import { FindingPage } from "@/components/patrol/finding-page";

export const metadata: Metadata = { title: "Finding · BubbleGum Analyst" };

export default async function Finding({ params }: { params: Promise<{ id: string }> }) {
  return <FindingPage id={(await params).id} />;
}
