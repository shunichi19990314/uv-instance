/**
 * Ultraviolet 3.2.10 (latest) - all in one server for Railway
 * -----------------------------------------------------------
 * Everything runs on a single HTTP port:
 *   /            -> the frontend (public/)
 *   /uv/*        -> Ultraviolet service worker bundle (@titaniumnetwork-dev/ultraviolet)
 *   /epoxy/*     -> EpoxyTransport (@mercuryworkshop/epoxy-transport)
 *   /baremux/*   -> bare-mux SharedWorker (@mercuryworkshop/bare-mux)
 *   /wisp/       -> Wisp TCP/UDP tunnel websocket (@mercuryworkshop/wisp-js)
 *   /healthz     -> Railway healthcheck
 *
 * Epoxy terminates TLS inside the browser, so this server never parses HTTP for
 * proxied sites - it only relays raw TCP frames over the /wisp/ websocket.
 */

import { createServer } from "node:http";
import { hostname } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import express from "express";
import { logging, server as wisp } from "@mercuryworkshop/wisp-js/server";

import { uvPath } from "@titaniumnetwork-dev/ultraviolet";
import { epoxyPath } from "@mercuryworkshop/epoxy-transport";
import { baremuxPath } from "@mercuryworkshop/bare-mux/node";

const __dirname = dirname(fileURLToPath(import.meta.url));
const publicPath = join(__dirname, "..", "public");

/* ---------------------------------------------------------------- wisp-js -- */

/* DEBUG | INFO | WARN | ERROR | NONE  (env: WISP_LOG_LEVEL) */
const level = String(process.env.WISP_LOG_LEVEL || "INFO").toUpperCase();
logging.set_level(logging[level] ?? logging.INFO);

/*
 * Hardening. The defaults already block private/loopback destinations, which is
 * what you want on a public box (otherwise your Railway instance becomes an SSRF
 * pivot into its own network). Keep them off unless you know why you need them.
 */
wisp.options.allow_private_ips = false;
wisp.options.allow_loopback_ips = false;
/* Wisp v2 is negotiated per-connection via the ws subprotocol; v1 clients
 * (EpoxyTransport 2.x) still work. Leave this at 2. */
wisp.options.wisp_version = 2;

/* Uncomment to cap how many tunnels one client / the whole server may hold:
 * wisp.options.stream_limit_per_host = 64;
 * wisp.options.stream_limit_total = 512;
 */
/* Uncomment to block destinations outright (values or [min, max] ranges):
 * wisp.options.port_blacklist = [25, 465, 587];
 */

/* --------------------------------------------------------------- frontend -- */

const app = express();
app.disable("x-powered-by");

/* Railway healthcheck (Settings -> Networking -> Healthcheck path: /healthz) */
app.get("/healthz", (_req, res) => res.status(200).type("text/plain").send("ok"));

/*
 * public/ is mounted FIRST on purpose: public/uv/uv.config.js has to win over
 * the stock dist/uv.config.js inside the @titaniumnetwork-dev/ultraviolet pkg.
 */
app.use(express.static(publicPath, { extensions: ["html"], index: "index.html" }));

/* Vendor assets (mounted last so they can never shadow the overrides above) */
app.use("/uv/", express.static(uvPath));
app.use("/epoxy/", express.static(epoxyPath));
app.use("/baremux/", express.static(baremuxPath));

/*
 * Anything that reached the origin server was, by definition, not intercepted by
 * the service worker -> serve the recovery page (it has a "register SW" button).
 */
app.use((_req, res) => {
	res.status(404).sendFile(join(publicPath, "404.html"));
});

app.use((err, _req, res, _next) => {
	console.error(err);
	if (!res.headersSent) res.status(500).type("text/plain").send("Internal Server Error");
});

/* ----------------------------------------------------------------- server -- */

const server = createServer();

server.on("request", (req, res) => {
	/*
	 * crossOriginIsolated is REQUIRED: EpoxyTransport uses SharedArrayBuffer,
	 * which browsers only expose to cross-origin isolated documents. Drop these
	 * two headers and the transport fails to initialise.
	 */
	res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
	res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
	app(req, res);
});

server.on("upgrade", (req, socket, head) => {
	/*
	 * Only hand /wisp/ (trailing slash matters) to wisp-js. Every other path is
	 * refused: wisp-js would otherwise treat it as a legacy "wsproxy" request and
	 * happily tunnel a raw websocket to whatever host:port the URL path spells
	 * out, which is not something you want on a public box.
	 */
	let pathname;
	try {
		pathname = new URL(req.url, "http://localhost").pathname;
	} catch {
		socket.destroy();
		return;
	}

	if (pathname === "/wisp/") {
		wisp.routeRequest(req, socket, head);
		return;
	}

	socket.destroy();
});

/* Railway injects PORT; fall back to 8080 for local development. */
let port = Number.parseInt(process.env.PORT || "", 10);
if (Number.isNaN(port)) port = 8080;

server.on("listening", () => {
	const address = server.address();
	console.log("Ultraviolet 3.2.10 listening on:");
	console.log(`\thttp://localhost:${address.port}`);
	console.log(`\thttp://${hostname()}:${address.port}`);
	console.log(`\twisp endpoint: /wisp/  (wisp-js, v1+v2)`);
});

server.on("error", (err) => {
	console.error("Failed to start HTTP server:", err);
	process.exit(1);
});

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

function shutdown() {
	console.log("SIGTERM received: closing HTTP server");
	server.close(() => process.exit(0));
	/* open wisp websockets can keep the handle alive - don't hang the deploy */
	setTimeout(() => process.exit(0), 5_000).unref();
}

server.listen({ port, host: "0.0.0.0" });
