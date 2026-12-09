# Publish on GitHub Pages

The app is static and can be hosted directly by GitHub Pages. Exam scans are processed in the browser; hosting does not require a marking server or Google AI Studio.

## One-time setup

1. Open [repository Settings → Pages](https://github.com/razimasri/ChilliAIStudio/settings/pages).
2. Under **Build and deployment**, set **Source** to **GitHub Actions**.
3. Merge the GitHub Pages setup PR into `main`.
4. Open the repository's **Actions** tab and wait for **Deploy GitHub Pages** to complete.
5. Visit **https://razimasri.github.io/ChilliAIStudio/**.

If the PR was merged before Pages was enabled, open **Actions → Deploy GitHub Pages → Run workflow**, choose `main`, and run it again. Future pushes to `main` automatically rebuild and deploy. Codespaces is not needed.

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
