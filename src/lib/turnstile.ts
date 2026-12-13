// The Turnstile widget's key: public by design (it is in every page with the widget), so it lives here.
// PUBLIC_TURNSTILE_SITE_KEY may replace it; locally the always-passing test key of Cloudflare is used.
const productionSiteKey = '0x4AAAAAAGrBiC1VJ2BZsdT0';
export const turnstileSiteKey: string = import.meta.env.PUBLIC_TURNSTILE_SITE_KEY
  || (import.meta.env.DEV ? '1x00000000000000000000AA' : productionSiteKey);
