/**
 * @file Opens the app's address once a person allowed it (decision 0086): a
 * full page load, which also reaches an address on the person's own device
 * (`http://127.0.0.1:…`) or the app's own scheme. Kept apart so the form's
 * tests can see where it went.
 */

/**
 * Opens an address.
 *
 * @param url - The app's address, with the code.
 */
export default function openApp(url: string): void {
  window.location.assign(url);
}
