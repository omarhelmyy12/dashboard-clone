// Render the real AiView with one server response. The source re-bundles itself because Node does not
// load JSX directly; the bundled pass exercises the same component React ships.
if (!process.argv.includes("--bundled")) {
  const { build } = await import("esbuild");
  const fs = await import("node:fs");
  const path = await import("node:path");
  const { execFileSync } = await import("node:child_process");
  const { fileURLToPath } = await import("node:url");
  const self = fileURLToPath(import.meta.url);
  const appRoot = path.resolve(path.dirname(self), "..");
  const output = path.join(path.dirname(self), ".uid1620-nexora-render.bundled.mjs");
  let status = 0;
  try {
    await build({
      absWorkingDir: appRoot,
      entryPoints: [path.relative(appRoot, self).replaceAll("\\", "/")],
      outfile: output, bundle: true, format: "esm", platform: "node",
      jsx: "automatic", external: ["react", "react-dom", "react-dom/server", "esbuild", "lucide-react"],
      loader: { ".js": "jsx" },
      logLevel: "silent",
    });
    execFileSync(process.execPath, [output, "--bundled", process.argv[2]], { stdio: "inherit" });
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    status = typeof error.status === "number" ? error.status : 1;
  } finally {
    fs.rmSync(output, { force: true });
  }
  process.exit(status);
}

const React = (await import("react")).default;
const { renderToStaticMarkup } = await import("react-dom/server");
const AiView = (await import("../src/components/views/AiView.jsx")).default;
const { ActionsContext } = await import("../src/context/ActionsContext.js");
const message = JSON.parse(Buffer.from(process.argv[3], "base64url").toString("utf8"));
const warnings = [];
const priorError = console.error;
console.error = (...args) => { warnings.push(args.map(String).join(" ")); };
let html;
try {
  html = renderToStaticMarkup(
    React.createElement(ActionsContext.Provider, { value: { sendChatMessage() {} } },
      React.createElement(AiView, {
        roleKey: "employee", messages: [message], chatInput: "", setChatInput() {}, chatBusy: false,
      })),
  );
} finally {
  console.error = priorError;
}
const paragraph = /<article class="chat-message assistant">[\s\S]*?<p>([\s\S]*?)<\/p>/.exec(html)?.[1] || "";
console.log(JSON.stringify({
  rendered: html.includes('<article class="chat-message assistant">'),
  nonblankAssistantText: paragraph.replace(/<[^>]+>/g, "").trim().length > 0,
  warnings,
}));
