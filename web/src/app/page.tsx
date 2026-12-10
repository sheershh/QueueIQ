import { Footer } from "@/components/Method";
import Story from "@/components/story/Story";
import site from "@/data/site.json";
import type { Site } from "@/lib/types";

const data = site as unknown as Site;

export default function Home() {
  return (
    <>
      <main>
        <Story site={data} />
      </main>
      <Footer site={data} />
    </>
  );
}
