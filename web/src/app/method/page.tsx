import type { Metadata } from "next";
import Method, { Footer } from "@/components/Method";
import site from "@/data/site.json";
import type { Site } from "@/lib/types";

const data = site as unknown as Site;

export const metadata: Metadata = {
  title: "How sure is this? | QueueIQ",
  description:
    "How QueueIQ's survival model was checked: calibration, ranking skill on later entry cohorts, " +
    "the past-error range and its limits.",
};

export default function MethodPage() {
  return (
    <>
      <main className="pt-28 md:pt-36">
        <Method site={data} />
      </main>
      <Footer site={data} />
    </>
  );
}
