"use strict";
/**
 * Distributed with Ultraviolet and compatible with most configurations.
 * (Extended here to actually wait for the worker to activate, which removes
 *  the race where the iframe navigates before the SW is controlling it.)
 */
const stockSW = "/uv/sw.js";

/**
 * List of hostnames that are allowed to run serviceworkers on http://
 * Railway's *.up.railway.app domain is https, so this only matters locally.
 */
const swAllowedHostnames = ["localhost", "127.0.0.1"];

/**
 * Global util - used in index.html and 404.html
 * @returns {Promise<ServiceWorkerRegistration>}
 */
async function registerSW() {
	if (!navigator.serviceWorker) {
		if (
			location.protocol !== "https:" &&
			!swAllowedHostnames.includes(location.hostname)
		)
			throw new Error("Service workers cannot be registered without https.");

		throw new Error("Your browser doesn't support service workers.");
	}

	const registration = await navigator.serviceWorker.register(stockSW);

	/* The stock UV service worker calls skipWaiting() + clients.claim(), so it
	 * activates on its own. Block until it does, otherwise the very first
	 * navigation to /uv/service/... can hit the origin server and 404. */
	const worker = registration.installing || registration.waiting || registration.active;
	if (worker && worker.state !== "activated") {
		await new Promise((resolve) => {
			const done = () => resolve();
			worker.addEventListener("statechange", () => {
				if (worker.state === "activated" || worker.state === "redundant") done();
			});
			setTimeout(done, 5000); /* never hang forever */
		});
	}

	return registration;
}
