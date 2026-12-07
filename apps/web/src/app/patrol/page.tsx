import type { Metadata } from "next";
import { Suspense } from "react";
import { PatrolPage } from "@/components/patrol/patrol-page";

export const metadata: Metadata = { title: "Patrol · BubbleGum Analyst" };

export default function Patrol() {
  return (
    <Suspense>
      <PatrolPage />
    </Suspense>
  );
}
