import { z } from "zod";
// WKWebView only permits bundled scripts. Avoid the dynamic compilation probe.
z.config({ jitless: true });
export { z };
