---
name: share-pages-publisher
description: Publish conversation summaries, Markdown, HTML, SVG, Mermaid diagrams, generated documents, slide decks, and frontend app artifacts to a Share Pages Cloudflare Worker. Use when the user asks to summarize context and upload it, create a Markdown/HTML/slides share link, make a public or encrypted sharing page, or publish a local document to Share Pages.
metadata:
  short-description: Publish docs to Share Pages
---

# Share Pages Publisher

Use this skill as the SOP for turning local files or the current Codex context into a Share Pages link.

Default posture: preserve the source format, publish publicly, and do not set a password unless the user explicitly asks for encryption.

## Configuration

This skill expects a local Share Pages Worker repo that provides `npm run import:document`.

Set the repo path before publishing:

```bash
export SHARE_PAGES_REPO="/path/to/share-pages-worker"
```

Generated drafts should stay inside the repo's ignored local workspace:

```text
$SHARE_PAGES_REPO/.share-pages/generated/
```

Preferred document import command:

```bash
npm run import:document -- \
  --file <file> \
  --project <project> \
  --category <category> \
  --title <title> \
  --slug <slug> \
  --id <id> \
  --path <path> \
  --transport auto \
  --type <html|markdown|svg|mermaid|text>
```

The import script uploads the source file and favicon to Cloudflare R2, then updates the catalog in Cloudflare KV. Markdown, SVG, Mermaid, and text should be stored as source and rendered at view time.

For speed, `--transport auto` can use the Cloudflare API when local `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` are available. Never put those values in a repository, skill, shared doc, or final answer.

## Workflow

1. Identify the source.
   - Existing HTML: inspect title/body, sanitize if needed, then import as HTML.
   - Existing Markdown: sanitize and preserve Markdown as the source format. Only render or wrap it as HTML if the user explicitly requests a standalone HTML artifact.
   - Current conversation/context: produce a concise Markdown synthesis first. Preserve that Markdown as source where possible; otherwise render to HTML for display.
   - SVG/Mermaid/diagram: preserve the raw source when the target supports it. Only wrap it in an HTML viewer when necessary for Share Pages display.
2. Choose project, category, title, slug, id, and path.
   - User-specified project/category/path always wins.
   - If the user asks for a new project or folder, create that top-level project/category path.
   - If unspecified, infer from file path, document title, and recent project context.
3. Build a shareable artifact.
   - Prefer raw source storage plus runtime preview for Markdown, SVG, Mermaid, and text.
   - Use HTML directly for existing HTML.
   - For slide decks or frontend slide apps, follow the "Slide/App Publishing" workflow below instead of uploading only a static export.
   - Use `scripts/render-markdown-html.mjs` only when the user explicitly asks for an HTML artifact.
4. Sanitize before upload.
   - Remove local absolute paths, file URLs, tokens, secrets, raw tool output, hidden reasoning, private service URLs, and sensitive customer data.
   - Keep useful technical structure after redaction.
5. Import to Cloudflare.
   - Run the import command from `$SHARE_PAGES_REPO`.
   - Use explicit `--path` for stable links when the user gave a folder or project structure.
6. Configure access.
   - Public by default.
   - Do not set a password or enable article encryption unless the user explicitly asks for it in the current task.
   - If content looks sensitive, warn briefly and ask for confirmation before encrypting rather than silently enabling encryption.
   - Never hard-code passwords in the skill or repository. Use only a password explicitly provided in the current task or already configured through the admin UI/Cloudflare secret workflow.
7. Verify.
   - Public page: `curl -s <url>` contains the title and does not contain private markers.
   - Encrypted page: unauthenticated `curl -s <url>` shows the password page, and the article setting has `encrypted: true`.
   - Confirm the root admin index shows the article under the chosen project/category if browser access is available.
8. Respond with the final URL, access state, and a short note about sanitization and storage.

## Routing Heuristics

Use lowercase slugs in URLs and title case labels in the admin UI.

| Signal | Category |
| --- | --- |
| Architecture, feasibility, comparison, investigation | `Research` |
| Installation, usage, onboarding, how-to | `Guides` |
| Implementation records, data structures, migration, deployment log | `Implementation Log` |
| Brainstorming, product direction, rough concepts | `Ideas` |
| Meeting/session/team recap | `Reports` |
| No clear category | `General` |

Project inference:

- If the user explicitly names a project, use that project.
- If the source path or title clearly contains a project name, use that project.
- If no project can be inferred, use `Documents`.

Examples:

- `/project-slug/research/<id>/`
- `/project-slug/guides/<id>/`
- `/project-slug/implementation-log/<id>/`
- `/documents/general/<id>/`

## Naming Rules

- Title: use frontmatter `title`, then H1, then HTML `<title>`, then a concise generated title.
- Slug: short descriptive ASCII slug when possible.
- ID: stable and unique. Prefer `<slug>-<date-or-source-id>` when the source has a date or sequence; otherwise let the import script append a content hash.
- Path: `/<project-slug>/<category-slug>/<id>/` unless the user specifies a different folder.

## Slide/App Publishing

Use this workflow when publishing OpenSlide, frontend-slides, HTML slide decks, or any frontend app where the user expects the share link to behave like the local preview.

Default goal: desktop users get the full interactive slide/app experience; mobile users get a lightweight reader that is fast and stable in Safari and weak networks.

1. Package the full app, not just the exported HTML.
   - Build the app from its real source, then copy `index.html` plus every required JS, CSS, font, image, and media asset into `$SHARE_PAGES_REPO/.share-pages/generated/<slug>/`.
   - Fix root-absolute asset paths such as `/assets/...` so they resolve under the Share Pages article path. Prefer relative paths plus a correct `<base href="<target-path>">`.
   - For OpenSlide public decks, remove or hide app-internal home/back links that point to `/`; do not expose the Draft/Themes/Assets slide browser in a shared deck.
   - Register the stable route in Share Pages KV with `npm run import:document -- --type html --path <target-path> --r2-prefix <shared-prefix>`.
   - Upload all companion assets under the same R2 prefix. The import command uploads the HTML and favicon only; it does not automatically upload arbitrary app assets.
2. Add a mobile lightweight reader unless the deck is already proven small and mobile-friendly.
   - Reuse exported slide images when available; otherwise render each slide to images before publishing.
   - Convert mobile images to compressed WebP, normally around 1280x720 and quality 80-85 for 16:9 decks.
   - In the published HTML entry, detect coarse/small mobile browsers and avoid loading the heavy desktop runtime. Serve a tiny reader with the slide images, previous/next controls, swipe or tap navigation, and `?p=<page>` state.
   - Keep desktop behavior intact: desktop should still load the full slide/app runtime when that is the intended experience.
3. Verify both runtimes.
   - `curl` the public page and at least one JS/CSS/image asset.
   - Use Playwright or an equivalent browser check for desktop: title visible, page count visible, next/arrow changes to `p=2`, and no HTTP errors.
   - For OpenSlide, verify there is no visible top-left home/back link to `/` in the published deck.
   - Use a mobile viewport or device profile: title visible, next button works, page changes to `p=2`, no HTTP errors, and the heavy desktop JS/CSS are not requested.
   - Inspect package size. If the desktop runtime is large, the mobile path must avoid loading it.
4. Be precise about what changed.
   - If only R2/KV/HTML artifacts changed, say that no Share Pages Worker code or source app code was changed.
   - If Cloudflare zone settings or Worker code were not deployed because the token lacks permissions, do not claim those optimizations were applied.
   - For mainland China access, first reduce payload and cache static assets. Do not imply ordinary Cloudflare global networking equals China Network acceleration; China Network requires separate Cloudflare/ICP setup.

## Markdown Compatibility Rendering

QuickShare-style behavior is preferred: store Markdown as text with a source type, then render it at view time. The command below is only for explicit "make an HTML file" requests.

From the skill directory:

```bash
node scripts/render-markdown-html.mjs \
  --file <source.md> \
  --out "$SHARE_PAGES_REPO/.share-pages/generated/<slug>.html" \
  --sanitized-out "$SHARE_PAGES_REPO/.share-pages/generated/<slug>.sanitized.md"
```

Then import the generated HTML from `$SHARE_PAGES_REPO`.

## Privacy Scan

Before import, run targeted scans on the generated artifact:

```bash
rg -n "/Users/|file:///|Bearer |TOKEN|API_KEY|SECRET|PASSWORD|COOKIE|TURNSTILE_SECRET|ADMIN_PASSWORD" <artifact>
```

If hits are only generic field names, inspect them and proceed. If a real value appears, redact and rescan.

## Encryption Notes

- `--encrypted` only marks the catalog entry. The real article gate is the article-specific setting in Cloudflare KV or the admin UI.
- For encrypted pages, unauthenticated access should show a password page instead of the document body.
- Passwords and encryption settings must be handled through the Share Pages admin UI or authenticated endpoint, not by writing secrets into this skill.

## Final Response

Keep the answer short:

- Final URL.
- Whether it is public or encrypted.
- What was uploaded and where it was categorized.
- Any important sanitization note.
- Mention if only Cloudflare data changed and no repository commit was needed.
