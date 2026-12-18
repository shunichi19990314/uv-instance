"use strict";
/**
 * @type {HTMLFormElement}
 */
const form = document.getElementById("uv-form");
/**
 * @type {HTMLInputElement}
 */
const address = document.getElementById("uv-address");
/**
 * @type {HTMLSelectElement}
 */
const searchEngine = document.getElementById("uv-search-engine");
/**
 * @type {HTMLParagraphElement}
 */
const error = document.getElementById("uv-error");
/**
 * @type {HTMLPreElement}
 */
const errorCode = document.getElementById("uv-error-code");
/**
 * @type {HTMLElement}
 */
const status = document.getElementById("uv-status");
/**
 * @type {HTMLIFrameElement}
 */
const frame = document.getElementById("uv-frame");
/**
 * @type {HTMLElement}
 */
const home = document.getElementById("uv-home");
/**
 * @type {HTMLElement}
 */
const landing = document.getElementById("uv-landing");

/** bare-mux talks to a SharedWorker which owns the active transport. */
const connection = new BareMux.BareMuxConnection("/baremux/worker.js");

function wispUrl() {
	return (
		(location.protocol === "https:" ? "wss" : "ws") + "://" + location.host + "/wisp/"
	);
}

function setStatus(text) {
	if (status) status.textContent = text;
}

/**
 * Make sure the SW is registered and EpoxyTransport is pointed at our /wisp/.
 */
async function boot() {
	setStatus("registering service worker...");
	await registerSW();

	setStatus("starting transport...");
	if ((await connection.getTransport()) !== "/epoxy/index.mjs") {
		await connection.setTransport("/epoxy/index.mjs", [{ wisp: wispUrl() }]);
	}

	setStatus("ready");
}

form.addEventListener("submit", async (event) => {
	event.preventDefault();

	error.textContent = "";
	errorCode.textContent = "";

	const url = search(address.value, searchEngine.value);

	try {
		await boot();
	} catch (err) {
		error.textContent = "Failed to start Ultraviolet.";
		errorCode.textContent = String(err);
		setStatus("error");
		return;
	}

	frame.src = __uv$config.prefix + __uv$config.encodeUrl(url);
	landing.style.display = "none";
	frame.style.display = "block";
	home.style.display = "flex";
});

home.addEventListener("click", () => {
	frame.src = "about:blank";
	frame.style.display = "none";
	landing.style.display = "block";
	home.style.display = "none";
	address.focus();
});

address.focus();
