import { Footer } from "@/components/ui/footer";
import { Navbar } from "@/components/ui/navbar";
import { CTASection } from "@/modules/landing/components/CtaSection";
import { FAQSection } from "@/modules/landing/components/FaqSection";
import { FeaturesSection as ContactSection } from "@/modules/landing/components/FeaturesSection";
import { HeroSection } from "@/modules/landing/components/HeroSection";
import { TrustLogos } from "@/modules/landing/components/TrustLogos";

// JSON-LD Structured Data for SEO
const jsonLd = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "SHASTRA",
  description:
    "SHASTRA is the ultimate competitive coding platform. Practice algorithm problems, compete in live contests, and prepare for technical interviews.",
  url: "https://shastra.dev",
  applicationCategory: "Education",
  operatingSystem: "Web Browser",
  offers: {
    "@type": "Offer",
    price: "0",
    priceCurrency: "USD",
  },
  aggregateRating: {
    "@type": "AggregateRating",
    ratingValue: "4.9",
    ratingCount: "2500",
  },
  creator: {
    "@type": "Organization",
    name: "SHASTRA",
    url: "https://shastra.dev",
  },
};

export function LandingPage() {
  return (
    <>
      {/* JSON-LD Structured Data */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <div className="flex min-h-screen flex-col bg-background">
        <Navbar />
        <main id="main-content" className="flex-1">
          <HeroSection />
          <TrustLogos />
          <ContactSection />
          <FAQSection />
          <CTASection />
        </main>
        <Footer />
      </div>
    </>
  );
}
