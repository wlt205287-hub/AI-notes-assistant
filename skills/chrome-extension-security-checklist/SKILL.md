---
name: chrome-extension-security-checklist
description: Check Chrome Extension projects before GitHub release or public sharing for leaked API keys, unsafe secret handling, overbroad Manifest V3 permissions, missing .gitignore coverage, and release-readiness issues. Use when reviewing or publishing browser extension code, especially projects using Notion, OpenAI-compatible APIs, DeepSeek, Chrome storage, content scripts, or background service workers.
---

# Chrome Extension Security Checklist

## Workflow

Use this skill when a Chrome Extension project is about to be committed, pushed to GitHub, zipped, or shared publicly.

1. Inspect the repository structure.
2. Scan for hardcoded secrets and token-like strings.
3. Review Manifest V3 permissions and host permissions.
4. Verify user secrets are stored locally at runtime, not committed.
5. Check release hygiene: `.gitignore`, `README`, `LICENSE`, and packed extension artifacts.
6. Report concrete findings and safe next steps.

## Secret Scan

Run the bundled script from the repository root when possible:

```powershell
powershell -ExecutionPolicy Bypass -File skills/chrome-extension-security-checklist/scripts/check_chrome_extension_security.ps1
```

If the skill is installed globally, run the script from its installed path and pass the project path:

```powershell
powershell -ExecutionPolicy Bypass -File <skill-path>/scripts/check_chrome_extension_security.ps1 -ProjectPath <extension-project>
```

Treat these as high-risk if found:

- Real Notion tokens, commonly `secret_...` or `ntn_...`
- Real model API keys, commonly `sk-...`
- `.env` files containing keys
- Private `.pem` extension signing keys
- Hardcoded `Authorization: Bearer <literal-secret>`
- Committed screenshots or docs containing visible tokens

Treat these as usually safe:

- Empty defaults such as `notionToken: ""`
- Placeholders such as `secret_xxx` or `sk-xxx`
- Runtime concatenation such as `"Bearer " + config.aiApiKey`
- Public API endpoints such as `https://api.notion.com/`
- Permission declarations needed by the extension

## Manifest Review

For `manifest.json`, verify:

- `manifest_version` is `3`.
- Background uses `service_worker`.
- `permissions` are minimal and justified.
- `host_permissions` only include domains the extension must access.
- Content scripts only match target sites, not `<all_urls>` unless absolutely required.
- No unnecessary permissions such as `tabs`, `cookies`, `webRequest`, or `scripting` without a clear reason.

## Storage Review

Prefer storing user-provided tokens in:

```javascript
chrome.storage.local
```

Avoid:

- Hardcoding keys in source files.
- Writing keys into `README.md`.
- Putting keys in committed `.env` files.
- Logging tokens to console.
- Sending tokens through content scripts unless unavoidable.

For extensions with network calls, prefer this separation:

- `content.js`: DOM extraction and `chrome.runtime.sendMessage`.
- `background.js`: all `fetch` calls and API token usage.
- `options.js`: read/write user configuration via `chrome.storage.local`.

## Release Hygiene

Check that `.gitignore` excludes:

- `.env`, `.env.*`
- `*.pem`
- `*.crx`
- zip packages if they may include private keys
- logs, temp files, editor folders

Check that public docs explain:

- Users must supply their own API keys.
- API keys are stored locally.
- Required Notion database properties.
- Required extension permissions at a high level.

## Reporting

Keep the final report concise:

- Start with whether any real secret was found.
- List risky files and line numbers.
- Distinguish real issues from safe placeholders.
- Provide exact remediation commands or edits when useful.
- If no issues are found, still mention residual risks such as screenshots, browser local storage, or untracked files not included in the scan.
