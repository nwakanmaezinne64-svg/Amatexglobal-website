import { sitemap, catalogueFetcher } from "./_lib/store-seo.js";
export const onRequestGet=({env})=>sitemap(catalogueFetcher(env));
