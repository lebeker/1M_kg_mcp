import { MODULE_ORIGIN, version } from '../../config';
import { readFileSync } from 'node:fs';

const sdk = readFileSync(require.resolve('@modelcontextprotocol/ext-apps/app-with-deps')).toString('base64');
export const uri = 'ui://kg/widget.html';
export const mimeType = 'text/html;profile=mcp-app';
export const csp = { resourceDomains: [MODULE_ORIGIN] };

// The host may cache this document. Only the tool result contains caller data.
export const html = `<!doctype html>
<meta charset="utf-8">
<style>body{font:16px system-ui;color:light-dark(#222,#eee);color-scheme:light dark}</style>
<div id="root">Waiting for widget…</div>
<script type="module">
import { App } from "data:text/javascript;base64,${sdk}";
const app = new App({ name: "kg-widget", version: "${version}" });
const target = document.getElementById("root");
app.ontoolresult = async result => {
  if (result.isError) {
    target.textContent = result.content[0]?.text || "Lookup failed";
    return;
  }
  const { code, dependencies, props } = result.structuredContent;
  const url = URL.createObjectURL(new Blob([code], {type:"text/javascript"}));
  try {
    const imports = Object.fromEntries(Object.entries(dependencies).map(([pkg, version]) =>
      [pkg, "${MODULE_ORIGIN}/" + pkg + "@" + version + (pkg === "react" ? "" : "?external=react")]));
    imports["react-dom/client"] = "${MODULE_ORIGIN}/react-dom@" + dependencies.react + "/client?external=react";
    const map = document.createElement("script");
    map.type = "importmap";
    map.textContent = JSON.stringify({imports});
    document.head.append(map);
    const [React, dom, widget] = await Promise.all([import("react"), import("react-dom/client"), import(url)]);
    dom.createRoot(target).render(React.createElement(widget.default, props));
  } catch (error) {
    target.textContent = "Widget failed: " + error.message;
  } finally {
    URL.revokeObjectURL(url);
  }
};
await app.connect();
</script>`;
