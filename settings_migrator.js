"use strict";

const DefaultSettings = {
	enabled: true,
	processName: "auto",
	debug: false,
	events: { match: true, bg: true, invite: true, ready: true, trade: true, apply: true, whisper: true }
};

// keeps saved values of known options, adds new ones, drops unknown ones
module.exports = function MigrateSettings(from_ver, to_ver, settings) {
	const out = {};
	for (const [key, def] of Object.entries(DefaultSettings)) {
		const saved = settings && settings[key];
		if (key === "events") {
			out.events = {};
			for (const ev of Object.keys(def)) out.events[ev] = saved && typeof saved[ev] === "boolean" ? saved[ev] : def[ev];
		} else {
			out[key] = saved !== undefined && typeof saved === typeof def ? saved : def;
		}
	}
	return out;
};
