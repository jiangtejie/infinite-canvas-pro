import assert from "node:assert/strict";
import test from "node:test";

import { isTeamorouterBaseUrl } from "./gemini";

test("识别 TeamoRouter 官方与历史域名", () => {
    for (const url of [
        "https://api.teamorouter.ai",
        "https://api.teamorouter.ai/v1beta",
        "https://api.teamorouter.com",
        "https://api.teamorouter.com/v1",
        "https://TEAMOROUTER.COM",
    ]) {
        assert.equal(isTeamorouterBaseUrl(url), true, url);
    }
    for (const url of [
        "https://generativelanguage.googleapis.com",
        "https://teamorouter.ai.example.com",
        "https://teamorouter.com.attacker.test",
        "not a url",
    ]) {
        assert.equal(isTeamorouterBaseUrl(url), false, url);
    }
});
