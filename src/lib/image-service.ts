/**
 * Astro's sharp image service, re-exported under a local entrypoint.
 *
 * The Amplify adapter swaps Astro's built-in service for its own, which builds
 * `/_image?url=` links. EmDash's image endpoint only reads `href=`, so every
 * image 404ed on Amplify. A local entrypoint counts as a custom service and is
 * left alone, so images keep Astro's `href=` links on every host.
 */
export { default } from "astro/assets/services/sharp";
