"use strict";
// Queue Pop Alarm: TERA flashes in the taskbar when something needs you while you are alt-tabbed.
const Notifier = require("./notifier");
const DUNGEONS = require("./dungeons.json");

const EVENTS = {
	match: "dungeon match ready",
	bg: "battleground ready",
	invite: "party / raid invite",
	ready: "ready check",
	trade: "trade / other requests from players",
	apply: "someone applies to your party",
	whisper: "whisper"
};
const REPEAT_BLOCK = 5000; // ms: the same alert flashes again only after this time

exports.NetworkMod = function QueuePopAlarm(mod) {
	const cfg = mod.settings;
	const say = text => mod.command.message(`<font color="#FFFFFF">${text}</font>`);

	const X64 = (mod.majorPatchVersion || 0) >= 100;
	const V = X64 ? { arbiter: 2, apply: 2, contract: 2, whisper: 4 } : { arbiter: 1, apply: 1, contract: 1, whisper: 2 };
	const procName = () => (cfg.processName && cfg.processName !== "auto" ? cfg.processName : X64 ? "TERA.osto" : "TERA");
	const notifier = new Notifier(text => mod.log(text));
	notifier.start(); // PowerShell needs ~1-2 s to start, so it is ready before the first alert

	const lastShown = new Map();

	function alert(event, text, key = event) {
		if (!cfg.enabled || !cfg.events[event]) return;
		const now = Date.now();
		if (now - (lastShown.get(key) || 0) < REPEAT_BLOCK) return;
		lastShown.set(key, now);
		notifier.flash(procName(), result => {
			if (result === "flashed") say(text); // you were away: so you know why TERA flashed
			if (cfg.debug) say(`${event}: ${result}`);
		});
	}

	const myName = () => (mod.game.me && mod.game.me.name) || "";
	const same = (a, b) => String(a || "").toLowerCase() === String(b || "").toLowerCase();
	const plain = html => String(html || "").replace(/<[^>]*>/g, "").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&amp;/gi, "&").trim();

	// ---------- matching ----------
	mod.hook("S_FIN_INTER_PARTY_MATCH", 1, e => {
		alert("match", `Dungeon ready: ${DUNGEONS[e.zone] || `zone ${e.zone}`}`);
	});
	mod.hook("S_BATTLE_FIELD_ENTRANCE_INFO", 1, () => {
		alert("bg", "Battleground ready");
	});

	// ---------- party ----------
	mod.hook("S_BEGIN_THROUGH_ARBITER_CONTRACT", V.arbiter, e => {
		const sender = X64 ? e.senderName : e.sender;
		if ((e.type === 4 || e.type === 5) && !same(sender, myName())) {
			alert("invite", `${e.type === 5 ? "Raid" : "Party"} invite from ${sender}`, `invite ${sender}`);
		}
	});
	let myReadyCheck = 0;
	mod.hook("C_CHECK_TO_READY_PARTY", "raw", () => { myReadyCheck = Date.now(); });
	mod.hook("S_CHECK_TO_READY_PARTY", "raw", () => {
		if (Date.now() - myReadyCheck > 3000) alert("ready", "Ready check");
	});
	mod.hook("S_OTHER_USER_APPLY_PARTY", V.apply, e => {
		alert("apply", `${e.name} (level ${e.level}) wants to join your party`, `apply ${e.name}`);
	});

	// ---------- requests from other players (trade, duel, ...) ----------
	// own requests (bank, merchant, ...) come with your own id as sender, those are ignored
	mod.hook("S_REQUEST_CONTRACT", V.contract, e => {
		if (e.senderId === mod.game.me.gameId || !e.senderName || same(e.senderName, myName())) return;
		alert("trade", e.type === 3 ? `Trade request from ${e.senderName}` : `Request from ${e.senderName}`, `trade ${e.senderName}`);
	});

	// ---------- whisper ----------
	mod.hook("S_WHISPER", V.whisper, e => {
		const author = X64 ? e.name : e.authorName;
		if (same(author, myName())) return;
		alert("whisper", `Whisper from ${author}: ${plain(e.message)}`, `whisper ${author}`);
	});

	// ---------- command: alarm ----------
	const onOff = v => (v ? "ON" : "OFF");

	mod.command.add("alarm", (sub, ...rest) => {
		sub = (sub || "").toLowerCase();
		if (sub === "" || sub === "on" || sub === "off") {
			cfg.enabled = sub === "on" ? true : sub === "off" ? false : !cfg.enabled;
			mod.saveSettings();
			return say(`Alarm ${onOff(cfg.enabled)}`);
		}
		if (sub === "debug") {
			cfg.debug = !cfg.debug;
			mod.saveSettings();
			return say(`Debug ${onOff(cfg.debug)}`);
		}
		if (EVENTS[sub]) {
			cfg.events[sub] = !cfg.events[sub];
			mod.saveSettings();
			return say(`${EVENTS[sub]}: ${onOff(cfg.events[sub])}`);
		}
		if (sub === "test") {
			const wait = Math.min(30, Math.max(1, parseInt(rest[0], 10) || 5));
			say(`TERA flashes in ${wait}s - alt-tab now.`);
			return mod.setTimeout(() => notifier.flash(procName(), result => say(
				result === "flashed" ? "Test: TERA flashed in the taskbar."
					: result === "active" ? "Test: TERA was the active window, so it did not flash. Alt-tab during the wait."
					: result === "no window" ? `Test: no window of ${procName()}.exe found (processName in config.json).`
					: `Test: ${result}`
			)), wait * 1000);
		}
		if (sub === "info" || sub === "status") {
			say(`Alarm ${onOff(cfg.enabled)}`);
			return say(`Events: ${Object.keys(EVENTS).map(k => `${k} ${onOff(cfg.events[k])}`).join(", ")}`);
		}
		[
			"alarm - on/off. TERA flashes in the taskbar when something needs you while you are alt-tabbed",
			"alarm test [seconds] - flash after some seconds (default 5), alt-tab meanwhile",
			`alarm ${Object.keys(EVENTS).join(" | ")} - turn single alerts on/off`,
			"alarm info - show settings"
		].forEach(say);
		return undefined;
	});

	this.destructor = () => {
		notifier.close();
		mod.command.remove("alarm");
	};
};
