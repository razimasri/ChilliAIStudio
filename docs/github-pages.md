# Publish on GitHub Pages

The app is static and can be hosted directly by GitHub Pages. Exam scans are processed in the browser; hosting does not require a marking server or Google AI Studio.

## One-time setup

1. Open [repository Settings → Pages](https://github.com/razimasri/ChilliAIStudio/settings/pages).
2. Under **Build and deployment**, set **Source** to **GitHub Actions**.
3. Open **Actions → Deploy GitHub Pages → Run workflow**, choose `main`, and run it if no deployment is already active.
4. Wait for the workflow to complete, then visit **https://razimasri.github.io/ChilliAIStudio/**.

The deployment workflow is already part of `main`. Future pushes to `main` automatically rebuild and deploy. Codespaces and Google AI Studio hosting are not required.

Open the HTTPS site directly in the phone browser to test live camera access. An embedded copy also needs camera permission from its containing page. Browser camera capabilities still vary by handset; native photo selection and file upload remain available.

## Build configuration

The workflow installs dependencies from the existing `bun.lock` with Bun 1.4.5, runs the production build, uploads only `dist`, and deploys through GitHub's Pages artifact action. Its deployment job has Pages/OIDC permissions; the build job reads repository contents and Pages configuration.

`actions/configure-pages` supplies the deployment base path. `VITE_BASE_PATH` passes it to Vite, so project URLs, renamed repositories and custom-domain roots use the configured site path. With no variable, ordinary local/root-domain builds keep `/`. The shared `publicAsset()` helper applies this base to samples, UI logos, PNG watermarks and PDF report logos. Vite manages bundled worker URLs; OpenCV already uses the deployment base.

For a local project-path build:

```sh
bun install --frozen-lockfile
VITE_BASE_PATH=/ChilliAIStudio/ bun run build
```

`CHROMIUM_PATH=/usr/bin/chromium npm run test:github-pages` builds an isolated production site and serves only `/ChilliAIStudio/`. The browser regression checks actual sample loading/calibration, PDF.js and SIMD OpenCV workers, HTML/UI icons, PNG watermark rendering and the PDF worker's embedded report logo. It fails on root-path asset requests or missing assets.

## Embed in an existing site

Host the built app separately, then place its HTTPS URL in an iframe on a full-width WordPress/custom-HTML page. The surrounding site keeps its own header. For example:

```html
<iframe
  src="https://razimasri.github.io/ChilliAIStudio/"
  title="ChilliMark"
  allow="camera"
  style="width:100%;height:calc(100dvh - 80px);min-height:600px;border:0"
></iframe>
```

Adjust the height for the containing site's actual header. Its Permissions Policy must also permit the app origin to use the camera; `allow="camera"` cannot override a restrictive parent response header. Files can still be chosen normally without camera access. A 403 from the WordPress/LiteSpeed host is a hosting/access problem, not something fixed by changing ChilliMark's marking code.
