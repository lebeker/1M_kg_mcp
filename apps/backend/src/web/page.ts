import { installImports } from '../browser-imports';
import type { Launch } from '../models/template';

// The parent owns the authorized request. Author modules run in an opaque origin.
const frame = `<!doctype html>
<meta charset="utf-8">
<style>body{font:16px system-ui;margin:2rem auto;max-width:70rem;padding:0 1rem}</style>
<div id="root">Loading application…</div>
<script type="module">
addEventListener("message", async event => {
  if (event.source !== parent) return;
  const target = document.getElementById("root");
  const { graph, code, dependencies, modules } = event.data;
  async function component(source) {
    const url = URL.createObjectURL(new Blob([source], {type:"text/javascript"}));
    try { return (await import(url)).default; }
    finally { URL.revokeObjectURL(url); }
  }
  try {
    ${installImports}
    const [React, dom, App] = await Promise.all([import("react"), import("react-dom/client"), component(code)]);
    const widgets = Object.fromEntries(await Promise.all(Object.entries(modules).map(
      async ([name, source]) => [name, await component(source)])));
    dom.createRoot(target, {onUncaughtError: error => target.textContent = error.message})
      .render(React.createElement(App, {graph, widgets}));
  } catch (error) {
    target.textContent = "Application failed: " + error.message;
  }
}, {once:true});
</script>`;

export function page({ templateId, graphId }: Launch) {
  return `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>KG application</title>
<style>iframe{position:fixed;inset:0;width:100%;height:100%;border:0}</style>
<body>Loading graph…
<script type="module">
try {
  const response = await fetch("/apps/${templateId}/data?graphId=${graphId}");
  if (!response.ok) throw new Error("Cannot load application (" + response.status + ")");
  const data = await response.json();
  document.title = data.graph.title;
  const frame = document.createElement("iframe");
  frame.title = data.graph.title;
  frame.sandbox = "allow-scripts";
  frame.srcdoc = ${JSON.stringify(frame).replaceAll('<', '\\u003c')};
  frame.onload = () => {
    frame.onload = null;
    frame.contentWindow.postMessage(data, "*");
  };
  document.body.replaceChildren(frame);
} catch (error) {
  document.body.textContent = error.message;
}
</script>`;
}
