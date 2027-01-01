# a7vicky.in

Abhishek’s personal website: engineering notes, Hindi poems and prose, photographs, and music.

## Publishing

**Write in Google Docs, move finished writing into its publishing folder, and sync.** Upload photos to the Galiyara Drive folder.

Start with the [publishing guide](PUBLISHING.md). Folder links are placeholders until the one-time Google connection is completed. After setup, use [Run workflow](https://github.com/a7vicky/a7vicky-in/actions/workflows/deploy.yml) to publish immediately, or wait for the six-hour schedule.

## Local development

Requires Node.js 20+, Python 3, and Bash. No package installation is needed.

```sh
cp .env.example .env      # Optional until Google Drive is connected
./preview.sh             # http://127.0.0.1:8080
```

Google Docs needs `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REFRESH_TOKEN`. Photos support the same OAuth credentials, or `GOOGLE_API_KEY` for a public folder. See `.env.example`. Never commit `.env`.

## Checks

```sh
node --test tests/docs-sync.test.mjs
node --check cms/sync.mjs
bash -n publish.sh preview.sh
```

Tests use mocked Google responses and temporary copies of the site. They do not access Google Drive or deploy anything.
