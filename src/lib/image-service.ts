/**
 * Astro's sharp image service, re-exported under a local entrypoint.
 *
 * The Amplify adapter swaps Astro's built-in service for its own, which builds
 * `/_image?url=` links. EmDash's image endpoint only reads `href=`, so every
 * image 404ed on Amplify. A local entrypoint counts as a custom service and is
 * left alone, so images keep Astro's `href=` links on every host.
 *
 * EmDash hands over CMS photos with the site's own address in front. The
 * endpoint also takes a bare path, so that address is dropped: pages then work
 * on whichever domain serves them and never carry the preview address.
 */
import type { ImageService } from "astro";
import sharp from "astro/assets/services/sharp";

const OWN_MEDIA = /([?&]href=)https?%3A%2F%2F[^&]+?(%2F_emdash%2Fapi%2Fmedia%2F)/;

const service: ImageService = {
	...sharp,
	getURL: async (...args) => (await sharp.getURL(...args)).replace(OWN_MEDIA, "$1$2"),
};

export default service;
