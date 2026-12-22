"use strict";
// Taskbar flash helper: one hidden PowerShell process that stays open while the mod is loaded.
const { spawn } = require("child_process");

const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.Encoding]::UTF8
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public static class QpaWin {
	[StructLayout(LayoutKind.Sequential)] public struct FLASHWINFO { public uint cbSize; public IntPtr hwnd; public uint dwFlags; public uint uCount; public uint dwTimeout; }
	[DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
	[DllImport("user32.dll")] static extern bool FlashWindowEx(ref FLASHWINFO f);
	public static bool IsActive(IntPtr h) { return GetForegroundWindow() == h; }
	// flash until the window is active again (FLASHW_ALL | FLASHW_TIMERNOFG)
	public static void Flash(IntPtr h) { FLASHWINFO f = new FLASHWINFO(); f.cbSize = (uint)Marshal.SizeOf(f); f.hwnd = h; f.dwFlags = 3 | 12; FlashWindowEx(ref f); }
}
'@
[Console]::Out.WriteLine('ready')
while ($null -ne ($proc = [Console]::In.ReadLine())) {
	try {
		$wins = @(Get-Process -Name $proc -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero } | ForEach-Object { $_.MainWindowHandle })
		if ($wins.Count -eq 0) { [Console]::Out.WriteLine('no window'); continue }
		if ($wins | Where-Object { [QpaWin]::IsActive($_) }) { [Console]::Out.WriteLine('active'); continue }
		foreach ($h in $wins) { [QpaWin]::Flash($h) }
		[Console]::Out.WriteLine('flashed')
	} catch { [Console]::Out.WriteLine('error ' + ($_.Exception.Message -replace '\s+', ' ')) }
}
`;

class Notifier {
	constructor(log) {
		this.log = log;          // (text) => void, for errors
		this.proc = null;
		this.waiting = [];       // callbacks, one per alert, in order
		this.buffer = "";
		this.closed = false;
	}

	start() {
		if (this.proc || this.closed) return;
		const encoded = Buffer.from(SCRIPT, "utf16le").toString("base64");
		const proc = spawn("powershell", ["-NoProfile", "-NoLogo", "-NonInteractive", "-EncodedCommand", encoded], { windowsHide: true });
		this.proc = proc;
		proc.stdout.setEncoding("utf8");
		proc.stdout.on("data", chunk => {
			this.buffer += chunk;
			let i;
			while ((i = this.buffer.indexOf("\n")) >= 0) {
				const line = this.buffer.slice(0, i).trim();
				this.buffer = this.buffer.slice(i + 1);
				if (!line || line === "ready") continue;
				const cb = this.waiting.shift();
				if (line.startsWith("error")) this.log(`taskbar flash failed: ${line.slice(6)}`);
				if (cb) cb(line);
			}
		});
		proc.stderr.on("data", () => {});
		proc.on("error", err => { this.log(`could not start PowerShell: ${err.message}`); this.reset(proc); });
		proc.on("exit", () => this.reset(proc));
		proc.stdin.on("error", () => {});
	}

	reset(proc) {
		if (this.proc !== proc) return;
		this.proc = null;
		this.buffer = "";
		const cbs = this.waiting;
		this.waiting = [];
		cbs.forEach(cb => cb("error helper closed"));
	}

	// flash the window of this process (e.g. "TERA"); cb gets "flashed", "active", "no window" or "error ..."
	flash(processName, cb) {
		this.start();
		if (!this.proc) return cb && cb("error no helper");
		this.waiting.push(cb || (() => {}));
		this.proc.stdin.write(String(processName).replace(/[\r\n]/g, "") + "\n");
	}

	close() {
		this.closed = true;
		if (this.proc) {
			try { this.proc.stdin.end(); } catch (e) { /* already closed */ }
			try { this.proc.kill(); } catch (e) { /* already gone */ }
		}
		this.proc = null;
	}
}

module.exports = Notifier;
