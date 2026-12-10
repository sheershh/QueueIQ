import Hero from "@/components/Hero";
import Method, { Footer } from "@/components/Method";
import Tool from "@/components/Tool";
import site from "@/data/site.json";
import type { Site } from "@/lib/types";

const data = site as unknown as Site;

export default function Home() {
  return (
    <>
      <header className="mx-auto flex max-w-[1200px] items-center justify-between px-6 py-5 md:px-10">
        <a href="#" className="font-display text-[26px] font-bold tracking-tight">
          QueueIQ
        </a>
        <nav className="flex gap-6 text-[15px] font-medium">
          <a href="#check" className="hover:text-teal">
            Check a project
          </a>
          <a href="#method" className="hidden hover:text-teal sm:inline">
            Method
          </a>
          <a href="https://github.com/sheershh/QueueIQ" className="hidden hover:text-teal sm:inline">
            Source
          </a>
        </nav>
      </header>
      <main>
        <Hero hero={data.hero} trainedOn={data.context.trained_on_rows} />
        <section id="check" className="scroll-mt-4 border-t border-rule bg-[#F7F8F6] py-16 md:py-20">
          <Tool site={data} />
        </section>
        <section id="method" className="scroll-mt-4 border-t border-rule py-16 md:py-20">
          <Method site={data} />
        </section>
      </main>
      <Footer site={data} />
    </>
  );
}
