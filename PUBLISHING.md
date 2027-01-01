# Publish from Google Docs and Drive

After the one-time connection, you do not need to edit code, export files, or make Git commits to publish.

## Your everyday workflow

| What you want to publish | What to do |
| --- | --- |
| Poem / कविता | Write in Google Docs. Put the finished document in your **Poems** folder. Each line stays a line; an empty line starts a new stanza. |
| Hindi writing / गद्य | Write in Google Docs. Put the finished document in your **Hindi Writing** folder. Separate paragraphs with an empty line. |
| Tech post | Write in Google Docs. Put the finished document in your **Tech Posts** folder. Use Docs headings, lists, and links; the importer uses Google's Markdown export. |
| Photo | Upload the image to your **Galiyara** folder. Add a Drive file description for the caption; otherwise the filename is used. |

The document name becomes the post title. Its creation date becomes the publication date. For tech posts, a file description supplies the summary; otherwise the first nonempty line is used. Reading time is calculated automatically.

Keep unfinished writing in a separate **Drafts** folder, outside these publishing folders. Only direct children of the configured folders are imported; nested folders and shortcuts are not imported. A document must have some text before it can publish.

**Publish now:** open [Publish workflow](https://github.com/a7vicky/a7vicky-in/actions/workflows/deploy.yml), select **Run workflow**, choose **main**, and run it. Wait for both build and deployment to turn green.

**Automatic publishing:** the same workflow checks every six hours. GitHub scheduled runs can be delayed. Edits in a published Google Doc appear on the next successful sync. A renamed document keeps the same URL because its Google document ID identifies the post.

To unpublish imported writing, move the document out of the publishing folder and run the workflow. To remove a photo, move it out of Galiyara. The next successful deployment removes it from the collection. Locally authored files in `cms/tech` and `cms/syahi` are independent and stay published.

Documents remain the source of truth: scheduled imports are built into the deployed website, not committed back into this repository. This avoids a Git commit for every edit.

## One-time setup — currently pending

The repository contains placeholder folder links. They deliberately do nothing until you replace them.

1. Create four Google Drive folders: **Poems**, **Hindi Writing**, **Tech Posts**, and **Galiyara**.
2. Paste the first three folder links into [`cms/docs/config.json`](cms/docs/config.json). Paste the photo folder link into `folderId` in [`cms/galiyara/config.json`](cms/galiyara/config.json). Full folder links or folder IDs work.
3. In [Google Cloud Console](https://console.cloud.google.com/), enable **Google Drive API**. Configure an OAuth consent screen and create an OAuth client with application type **Desktop app**.
4. On your own computer, with Node.js 20 or newer installed, run:

   ```sh
   node cms/galiyara/setup-auth.mjs --oauth
   ```

   Enter the client ID and client secret, open the printed authorization link, and sign in to the Google account that owns the folders. The browser returns to a temporary localhost callback. Credentials are saved to the gitignored `.env` file; keep this file private.

5. Open [repository Actions secrets](https://github.com/a7vicky/a7vicky-in/settings/secrets/actions). Copy the values from `.env` into three separate secrets: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REFRESH_TOKEN`. Do not include the surrounding shell quotes.
6. Commit and push the folder configuration changes once. Run the Publish workflow to check the connection.

Google Docs can stay private to your authorized account, but **everything in a publishing folder becomes public on your website**. The photo gallery loads images directly from Drive, so the photos must allow **Anyone with the link → Viewer**. An API key alone cannot replace the OAuth connection used for Docs exports.

For an External OAuth app, Testing mode can cause refresh tokens to expire after seven days. Use the appropriate Production/Internal consent configuration for your account, following Google's requirements. If authorization expires, run setup again and replace the refresh-token secret.

## Formatting

- Poems and prose import plain text. Poetry preserves line and stanza breaks; prose preserves paragraphs.
- Tech posts support the site's basic Markdown renderer: headings, lists, emphasis, links, and fenced code blocks. Complex tables, Docs layouts, and embedded images are not guaranteed to carry over. Preview the first post before relying on these.
- Raw HTML in tech Markdown is escaped, and Hindi writing is rendered as text.
- Don't repeat the document title as the opening line unless you want it displayed twice.

## Preview locally

```sh
./publish.sh --docs       # Import and build all three writing folders
./publish.sh --galiyara   # Import only photos
./preview.sh             # Open http://127.0.0.1:8080
```

The local publishing commands build files; they do not push to GitHub. `preview.sh` loads local credentials through `.env` and serves only public site files. A failed sync stops the preview so it cannot look like a successful import.

## If a sync fails

Open the failed workflow run and inspect **Sync Google Docs, photos, and local content**. Check folder links, Google access, and repository secrets. A Google Docs failure stops deployment; the previously deployed site stays live. Re-run the workflow once corrected. Placeholder folders are skipped without requiring credentials.

Technical reference: [Google Drive document exports](https://developers.google.com/workspace/drive/api/reference/rest/v3/files/export) and [supported export formats](https://developers.google.com/workspace/drive/api/guides/ref-export-formats).
