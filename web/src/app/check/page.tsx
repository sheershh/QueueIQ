import type { Metadata } from "next";
import { Footer } from "@/components/Method";
import Tool from "@/components/Tool";
import site from "@/data/site.json";
import type { Site } from "@/lib/types";

const data = site as unknown as Site;

export const metadata: Metadata = {
  title: "Check a project | QueueIQ",
  description:
    "Pick a US county and describe a power project: see what happened to comparable projects in the " +
    "PJM, MISO, CAISO and SPP queues, and how a survival model ranks it.",
};

export default function CheckPage() {
  return (
    <>
      <main className="pt-28 md:pt-36">
        <Tool site={data} />
      </main>
      <Footer site={data} />
    </>
  );
}
