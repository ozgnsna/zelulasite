let configured = false;

// Call only after the storefront admin guard resolves. The consent bootstrap
// installs the gtag queue before hydration, even when the network script is slow.
export function configureGoogleTags(
  ga = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID,
  ads = process.env.NEXT_PUBLIC_GOOGLE_ADS_ID,
) {
  if (configured || typeof window.gtag !== "function") return;
  const measurement = ga?.replace(/[^a-zA-Z0-9/_-]/g, "");
  const advertising = ads?.replace(/[^a-zA-Z0-9/_-]/g, "");
  if (!measurement && !advertising) return;
  window.gtag("js", new Date());
  if (measurement) window.gtag("config", measurement, { send_page_view: false });
  if (advertising) window.gtag("config", advertising);
  configured = true;
}
