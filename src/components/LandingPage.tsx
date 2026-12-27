import { useEffect } from "react";

interface LandingPageProps {
  /** Primary CTA: go to the main page (Library) */
  onStartReading: () => void;
  /** Link CTA: go to the walkthrough */
  onWalkthrough: () => void;
}

// First page for new and returning visitors.
// Desktop: fits exactly one screen (no vertical scroll); text on the left, artwork anchored bottom-right.
// Sizes use min(vw, svh) so short/wide windows shrink the content instead of scrolling.
// Mobile: single column — logo, headline, text, full-width CTA, link, then the artwork underneath.
export default function LandingPage({ onStartReading, onWalkthrough }: LandingPageProps) {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = "Incluread — Reading should work for everyone";
    window.scrollTo(0, 0);
    return () => {
      document.title = previousTitle;
    };
  }, []);

  return (
    <main
      id="landing-root"
      className="relative flex min-h-[100svh] flex-col overflow-hidden bg-white font-sans text-[#19334A] lg:h-[100svh] lg:min-h-[520px]"
    >
      {/* Text column */}
      <div className="relative z-10 flex flex-col px-6 pb-0 pt-6 sm:px-10 sm:pb-6 sm:pt-8 flex-1 lg:pb-[10svh] lg:pl-[7.5%] lg:pr-0 lg:pt-[5svh]">
        <header>
          <img
            src="/landing/incluread-logo.png"
            alt="Incluread"
            width={1981}
            height={449}
            className="h-auto w-[140px] sm:w-[170px] lg:w-[min(12vw,22svh)] lg:min-w-[140px] lg:max-w-[260px]"
          />
        </header>

        <div className="flex flex-1 flex-col justify-center py-0 sm:py-6 lg:contents">
        <div aria-hidden="true" className="min-h-6 basis-0 grow-[70] sm:hidden" />
        <div className="lg:mt-[16svh] lg:max-w-[60%]">
          <h1 className="text-[min(8.2vw,7.2svh)] font-extrabold leading-[1.04] tracking-[-0.025em] sm:text-[min(9vw,7.2svh)] lg:text-[max(2rem,min(4.4vw,8svh))]">
            Reading should work<br /> for{" "}
            <span className="whitespace-nowrap text-[#FE8460]">everyone.</span>
          </h1>

          <p className="mt-8 max-w-[22rem] text-[1.0625rem] leading-[1.5] sm:mt-6 sm:max-w-md sm:text-lg lg:mt-[min(2.4vw,4.5svh)] lg:max-w-none lg:text-[max(1rem,min(1.9vw,3.6svh))] lg:leading-[1.4]">
            INCLUREAD helps you read, learn
            <br className="hidden lg:block" /> and remember in a way that
            <br className="hidden lg:block" /> feels right for you.
          </p>
        </div>

        <div aria-hidden="true" className="min-h-6 basis-0 grow-[77] sm:hidden" />
        <div className="flex flex-col items-stretch gap-6 sm:mt-8 sm:flex-row sm:items-center sm:gap-8 lg:mt-auto lg:gap-[min(2.6vw,4.4svh)] lg:pt-4">
          <button
            type="button"
            onClick={onStartReading}
            className="inline-flex h-[52px] items-center justify-center rounded-2xl bg-[#FE987A] px-10 text-base font-bold text-[#19334A] shadow-[0_10px_24px_-10px_rgba(254,152,122,0.8)] transition-all hover:bg-[#F5865F] active:scale-[0.98] lg:h-[max(2.75rem,min(2.9vw,5.8svh))] lg:rounded-[min(0.95vw,1.9svh)] lg:px-[min(2.5vw,5svh)] lg:text-[max(0.875rem,min(1vw,2svh))]"
          >
            Start Reading
          </button>
          <a
            href="/walkthrough"
            onClick={(e) => {
              e.preventDefault();
              onWalkthrough();
            }}
            className="inline-flex min-h-12 items-center justify-center text-base font-medium underline decoration-[1.5px] underline-offset-4 transition-colors hover:text-[#016271] lg:min-h-10 lg:text-[max(0.875rem,min(0.95vw,1.9svh))]"
          >
            Walk me through
          </a>
        </div>
        <div aria-hidden="true" className="min-h-6 basis-0 grow-[86] sm:hidden" />
        </div>
      </div>

      {/* Artwork: a single composed image (person + circles), so there is nothing to keep aligned.
          Desktop: anchored bottom-right. Mobile: full width under the text. */}
      <div className="relative flex w-full items-end justify-center px-9 sm:px-10 lg:pointer-events-none lg:absolute lg:bottom-0 lg:right-[3vw] lg:block lg:w-[min(52vw,105svh)] lg:flex-none lg:p-0">
        <img
          src="/landing/hero-art-1400.webp"
          srcSet="/landing/hero-art-900.webp 900w, /landing/hero-art-1400.webp 1400w, /landing/hero-art-2000.webp 2000w"
          sizes="(min-width: 1024px) 52vw, 100vw"
          alt="A woman reading on a tablet, surrounded by colorful circles"
          width={2044}
          height={1557}
          decoding="async"
          className="h-auto w-full max-w-[640px] lg:max-w-none"
        />
      </div>
    </main>
  );
}