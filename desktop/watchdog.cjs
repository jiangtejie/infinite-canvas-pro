const { spawn } = require("node:child_process");

// Electron 主进程崩溃/被强杀时，before-quit 不会执行；这个看门狗负责结束它拉起的 Go/Next 子进程，避免残留占用端口。
const parentPid = Number(process.env.DESKTOP_PARENT_PID);
const [command, ...args] = process.argv.slice(2);
if (!command) process.exit(2);

let child = null;
let timer = null;
let stopping = false;

function stopChild() {
  if (!child || child.killed) return;
  try { child.kill(); } catch {}
}

function exit(code) {
  if (stopping) return;
  stopping = true;
  if (timer) clearInterval(timer);
  stopChild();
  process.exit(code);
}

child = spawn(command, args, { stdio: "inherit", env: process.env, windowsHide: true });
child.once("error", (error) => {
  console.error("[watchdog] child failed: " + error.message);
  exit(1);
});
child.once("exit", (code, signal) => {
  exit(code == null ? (signal ? 1 : 0) : code);
});

process.on("SIGTERM", () => exit(0));
process.on("SIGINT", () => exit(0));

if (Number.isInteger(parentPid) && parentPid > 0) {
  timer = setInterval(() => {
    try {
      process.kill(parentPid, 0);
    } catch {
      console.error("[watchdog] parent process exited; stopping child");
      exit(0);
    }
  }, 2000);
}
