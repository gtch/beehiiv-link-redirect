# beehiiv-link-redirect

This project let you generate a static website to replace a Beehiiv tracking links site. It works out the mapping between Beehiiv tracking links and the real destination URLs, then serves permanent redirects from those tracking URLs.

I created this because a newsletter I like moved off Beehiiv and suddenly years of newsletter links were broken. This project is designed to be hosted at the original branded subdomain used by Beehiiv for tracking links, so that clicking a link in the newsletter starts working again. 

## What it does

Beehiiv wraps every link in a sent email through a tracking redirector. When a reader clicks a link their request hits Beehiiv's servers which does mysterious metrics magic, then redirects to the real URL. 

This project pre-resolves those tracking links by using the plain-text part of the original emails (which contains the real URLs) and publishes a static site of permanent redirects. Every tracking URL gets its own page at the same path (`/ss/c/<id>`), which issues a 301 redirect to the real destination.

This only works if your newsletter had a custom host for the tracking links, ie you used something other than the default `link.mail.beehiiv.com` domain. You *must* set your custom tracking host in the TRACKING_URL_PREFIX environment variable so the code knows which URLs to process. 

## Input files

The content collection loader reads from two sources:

| Path | Contents                                                   |
|---|------------------------------------------------------------|
| `src/emails/beehiiv/posts.csv` | Post export from Beehiiv                                   |
| `src/emails/received/` | `.eml` files of emails received by a newsletter subscriber |

You should copy these files into those folders before building the site.

The project was designed to use .eml files named by date-time of receipt (e.g. `2025-06-23-040331.eml`), though the filename you use probably shouldn't matter too much.

## How redirects are generated

Each EML file is a MIME multipart email with two parts:

- **`text/html`** — the rendered newsletter, where every link is a Beehiiv tracking URL
- **`text/plain`** — a Markdown-formatted version, where links are the real destination URLs with the original link text preserved

The build process:

1. Parses the HTML part and extracts all tracking links (those starting with `TRACKING_URL_PREFIX`) along with their visible link text.
2. Parses the plain-text part and extracts all Markdown links (`[text](url)`) along with their link text.
3. Aligns the two lists by matching on normalised link text (HTML entities decoded, punctuation stripped), producing `(tracking_url, destination_url)` pairs.
4. For any tracking link where text matching fails, falls back to the corresponding link from the Beehiiv CSV export, using the email subject line to identify the matching post.
5. Derives a redirect ID from the third path segment of each tracking URL (the segment immediately following `/ss/c/`), truncated to 255 characters to avoid problems on Linux filesystems.
6. Generates a static page at `/ss/c/<id>` for each pair, issuing a 301 redirect to the destination URL.

## How Beehiiv tracking URLs work

A full Beehiiv tracking URL looks like:

```
https://link.mail.example.com/ss/c/u001.<BLOB>/<DATE>/<PII>/<INDEX>/h001.<HMAC>
```

There doesn't seem to be much documentation on how Beehiiv tracking URLs work; the best interpretation that I have determined is as follows:

| Segment   | Description                                                                                                                                                                              |
|-----------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `u001`    | Probably a tracking URL format version tag.                                                                                                                                              |
| `<BLOB>`  | Base64url-encoded binary payload: almost certainly the destination URL encoded somehow, possibly encrypted because it seems to be 16-byte blocks like Cipher Block Chaining uses.        |
| `<DATE>`  | Seems to be a base-36 encoded version of the number of days after 19 August 2009 that this email was created, though I have no idea why this is so or if that date is significant.       |
| `<PII>`   | An ID that uniquely identifies you, the subscriber, and possibly the specific email too. Changes for each person who received the email, whereas other segments don't change per person. |  
| `<INDEX>` | Index number of the link, relative to the start of the email. Includes an `h` prefix so it starts at `h0` and counts up for each tracking link in the email.                             |
| `h001`    | Probably a hash format version tag.                                                                                                                                                      |
| `<HMAC>`  | Probably an HMAC signature over the URL to prevent tampering and track those sweet sweet clicks more accurately.                                                                         |


Beehiiv appends a `_bhlid` query parameter to destination URLs, and appears to be a per-subscriber click-tracking token. It is stripped from all destination URLs during processing.

## Environment variables

| Variable              | Default                         | Description                                               |
|-----------------------|---------------------------------|-----------------------------------------------------------|
| `TRACKING_URL_PREFIX` | `https://link.mail.example.com` | Only links with this prefix are treated as tracking links |
| `REMOVE_BHLID`        | `true`                          | Strip the `_bhlid` query parameter from destination URLs  |

Set these in a `.env` file at the project root if you need to override the defaults.

## Building and running

Install dependencies:

```sh
bun install
```

Build the static site:

```sh
TRACKING_URL_PREFIX="https://link.mail.example.com" bun run build
```

The output is written to `./dist/`. Deploy it to any static host. Requests to `/ss/c/<id>` will be served the pre-built redirect pages.

To preview the build locally:

```sh
TRACKING_URL_PREFIX="https://link.mail.example.com" bun run preview
```

To run a development server (rebuilds on file changes):

```sh
TRACKING_URL_PREFIX="https://link.mail.example.com" bun run dev
```

Probably works with `node` as well as `bun`, but I haven't tested that.