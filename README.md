# GB STUDY — Exampur Portal

Full-stack React + TypeScript + Express web application for browsing batches, live/recorded lectures, notes PDFs, watch history, and optional community batch sharing.

## Quick Start

```bash
npm install
npm run dev
```

## Production Build

```bash
npm run build
npm start
```

## Environment Variables

Copy `.env.example` to `.env` and configure:

- `PORT` — HTTP server port (default: `3000`)
- `SESSION_SECRET` — Random secret string for signing session cookies

## Cloudflare Pages Deployment

After running `npm run build`, copy `dist-cf/_worker.js` into `dist/_worker.js` and deploy `dist/` via Wrangler or Direct Upload.
