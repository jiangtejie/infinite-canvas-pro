const fs = require("node:fs");
const path = require("node:path");

// electron-builder 的 extraResources 默认会排除 node_modules，单独在打包后补进去。
module.exports = async function afterPack(context) {
  const desktopDir = path.resolve(__dirname, "..");
  const source = path.join(desktopDir, "..", "web", ".next", "standalone", "node_modules");
  const target = path.join(context.appOutDir, "resources", "web", "node_modules");
  if (!fs.existsSync(source)) {
    throw new Error("缺少 Next standalone node_modules，请先在 web 下执行 bun run build");
  }
  fs.rmSync(target, { recursive: true, force: true });
  fs.cpSync(source, target, { recursive: true });
  console.log("copied Next node_modules -> " + target);
};
