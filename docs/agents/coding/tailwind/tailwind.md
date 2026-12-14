# Tailwind CSS — Documentation Lookup

> **Hybrid lookup.** The table below supplies cached entry points. Fetch the URL
> for your concept; follow [library lookup](../library-docs.md) for version/content
> verification and failures. Repair rows only within authorized documentation
> maintenance. Fetch the live page for current API.

- **Canonical docs:** https://tailwindcss.com/docs
- **URL scheme:** `https://tailwindcss.com/docs/<page>`
- **Version:** confirm from `package.json` / lockfile and fetch docs for the
  installed major version. Use its upgrade guide to check installation,
  configuration, theme, content-detection, and build-plugin differences.

## Concept → URL table (cached entry points)

`Verified`: `✓ <date>` = confirmed live that date · `seed` = curated, confirm on
first use. Dates change only after live verification in authorized maintenance.

| Concept                                     | URL                                                            | Verified     |
| ------------------------------------------- | -------------------------------------------------------------- | ------------ |
| Install (Vite)                              | https://tailwindcss.com/docs/installation/using-vite           | seed         |
| Install (PostCSS)                           | https://tailwindcss.com/docs/installation/using-postcss        | seed         |
| v3 → v4 upgrade guide                       | https://tailwindcss.com/docs/upgrade-guide                     | ✓ 2026-07-10 |
| Utility-first basics                        | https://tailwindcss.com/docs/styling-with-utility-classes      | seed         |
| States & variants (hover/focus)             | https://tailwindcss.com/docs/hover-focus-and-other-states      | seed         |
| Responsive design                           | https://tailwindcss.com/docs/responsive-design                 | seed         |
| Dark mode                                   | https://tailwindcss.com/docs/dark-mode                         | ✓ 2026-07-10 |
| Theme tokens (`@theme`)                     | https://tailwindcss.com/docs/theme                             | seed         |
| Colors                                      | https://tailwindcss.com/docs/colors                            | seed         |
| Adding custom styles (`@utility`, `@apply`) | https://tailwindcss.com/docs/adding-custom-styles              | seed         |
| Functions & directives                      | https://tailwindcss.com/docs/functions-and-directives          | ✓ 2026-07-10 |
| Content detection (`@source`)               | https://tailwindcss.com/docs/detecting-classes-in-source-files | seed         |
| Preflight (base reset)                      | https://tailwindcss.com/docs/preflight                         | seed         |
| Editor setup / IntelliSense                 | https://tailwindcss.com/docs/editor-setup                      | seed         |

## Using Tailwind with Lit when that stack is selected

When a caller selects both Tailwind and Lit, Tailwind's global stylesheet does **not**
cross Lit's shadow boundary. Build an integration from the current documentation and
adopt only trusted, compiled CSS into each component's shadow root. Theme tokens
expressed as CSS custom properties can cross that boundary when the selected design
uses them.

- [Lit documentation map](../lit/lit.md): READ WHEN the caller selects both Lit and Tailwind CSS — fetch the current Lit styles API before implementing this integration; do not rely on a frozen code sample.

> **Security:** `unsafeCSS()` must only ever receive **trusted, compiled** CSS —
> never user input. See [../security/configuration.md](../../security/coding/configuration.md)
> (CSP / inline styles), [../security/browser-security.md](../../security/coding/browser-security.md), and [../security/xss.md](../../security/coding/xss.md).
