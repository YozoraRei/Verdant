# Texture and Image Assets

Files here are served by Vite from the web root: `apps/web/public/assets/textures/<name>` is available at `/assets/textures/<name>`.

The loading scene background (`.entry-loading` in `src/styles/globals.css`) is:

`apps/web/public/assets/textures/loadingscene.webp`

Do not put large source files (for example the original PNG) in this folder: everything under `public/` is copied into the production build.
