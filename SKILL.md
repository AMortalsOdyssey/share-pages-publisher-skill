---
name: share-pages-publisher
description: Publish conversation summaries, Markdown, HTML, SVG, Mermaid diagrams, and generated documents to a Share Pages Cloudflare Worker. Use when the user asks to summarize context and upload it, create a Markdown or HTML share link, make a public or encrypted sharing page, or publish a local document to Share Pages.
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
