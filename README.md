[![Version](https://img.shields.io/github/v/release/Screenly/outlook-calendar-app)](https://github.com/Screenly/outlook-calendar-app/releases/latest)

# Screenly Outlook Calendar App

![Outlook Calendar App Preview](/screenshots/schedule-1920x1080.webp)

## Layouts

There are two designs, chosen with the **Display** setting (`calendar_mode`).

### Modern (default)

The current or next event large, with what comes after it grouped by day. **Modern – next event only** fills the screen with just the current or next event, for a panel outside a meeting room.

| Landscape                                                 | Portrait                                                 |
| --------------------------------------------------------- | -------------------------------------------------------- |
| ![Modern landscape](/screenshots/schedule-1920x1080.webp) | ![Modern portrait](/screenshots/schedule-1080x1920.webp) |

### Classic

The original calendar view: a schedule list or a daily or weekly grid.

| View     | Landscape                                                                   | Portrait                                                                   |
| -------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Schedule | ![Classic schedule landscape](/screenshots/classic-schedule-1920x1080.webp) | ![Classic schedule portrait](/screenshots/classic-schedule-1080x1920.webp) |
| Weekly   | ![Classic weekly landscape](/screenshots/classic-weekly-1920x1080.webp)     | ![Classic weekly portrait](/screenshots/classic-weekly-1080x1920.webp)     |
| Daily    | ![Classic daily landscape](/screenshots/classic-daily-1920x1080.webp)       | ![Classic daily portrait](/screenshots/classic-daily-1080x1920.webp)       |

## Getting Started

```bash
bun install
```

## Deployment

Create and deploy the Edge App:

```bash
screenly edge-app create --name outlook-calendar --in-place
bun run deploy
screenly edge-app instance create
```

### Releasing

Pushes to `main` start a stage deploy, which waits for approval. To release to production, tag a commit on `main` and push the tag (the workflow refuses tags not on `main`); the production deploy also waits for approval:

```bash
git checkout main && git pull
git tag v26.10.0
git push origin v26.10.0
```

Then publish a GitHub Release whose notes list the pull requests merged since the previous release. Add `--draft` to review the notes before publishing:

```bash
gh release create v26.10.0 --verify-tag --generate-notes --title v26.10.0
```

## Configuration

The app accepts the following settings via `screenly.yml`:

| Setting             | Description                                                                                                                                                                                        | Type     | Default  |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | -------- |
| `access_token`      | OAuth access token for Microsoft Graph API. For testing only — in production, tokens are fetched dynamically via the Screenly integration.                                                         | optional | -        |
| `calendar_id`       | Outlook Calendar ID to display events from. Leave blank to use the default calendar.                                                                                                               | optional | -        |
| `calendar_mode`     | **Display**: `agenda` (Modern – next 30 days), `agenda_weekly` (next 7 days), `agenda_daily` (today only), `agenda_next` (next event only), or `schedule`, `weekly`, `daily` for the Classic views | optional | `agenda` |
| `override_locale`   | Override the default locale (e.g. `fr`, `de`)                                                                                                                                                      | optional | `en`     |
| `override_timezone` | Override the default timezone (e.g. `America/New_York`). Defaults to the system timezone if left blank                                                                                             | optional | -        |
| `display_errors`    | Display errors on screen for debugging purposes                                                                                                                                                    | optional | `false`  |
| `sentry_dsn`        | Sentry DSN for error tracking and monitoring                                                                                                                                                       | optional | -        |

## Development

```bash
bun install      # Install dependencies
bun run dev      # Start development server
```

Update `mock-data.yml` with your `screenly_app_auth_token` and set `screenly_oauth_tokens_url` to your local token proxy.

## Testing

```bash
bun run test     # Unit tests
bun run build && npx playwright test -c node_modules/@screenly/edge-apps/configs/playwright.js e2e/app.spec.ts   # Behaviour tests against the production build
```

## Screenshots

Generate screenshots at all supported resolutions:

```bash
bun run screenshots
```

Screenshots are saved to the `screenshots/` directory.

## Connecting to Outlook Calendar

This app uses the **Microsoft Graph API** and requires a Microsoft OAuth access token. In production, Screenly manages the OAuth flow automatically.

To connect your Microsoft account:

1. Go to the [Integrations](https://app.screenlyapp.com/manage/integrations) page in Screenly.
2. Click **+ Connect** next to **Outlook Calendar**.
3. Follow the OAuth consent flow to grant Screenly access to your Outlook Calendar data.

Once connected, the app will fetch and refresh the access token automatically.

## Getting the Calendar ID

By default, the app displays events from your primary Outlook calendar. To use a specific calendar:

1. Open [Outlook Web](https://outlook.live.com/) or the Outlook desktop app.
2. Right-click the calendar you want in the left sidebar and select **Calendar properties** (or **Settings**).
3. Copy the calendar ID from the URL or settings page.
4. Use this value as your `calendar_id` setting. Leave blank to use the default calendar.
