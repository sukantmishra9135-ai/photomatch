# Face Match Finder

Face Match Finder is a browser-based app that helps you find only the photos that contain the same person as your uploaded reference image.

## What it does

- Upload one reference photo.
- Paste a public Google Drive folder link that contains many photos.
- The app scans every image and shows only the photos where the same person appears.
- It also works for group photos by checking every detected face in each image.

## Files

- `index.html`: app structure
- `styles.css`: app styling
- `app.js`: face matching and Google Drive logic

## How to run

Because the app loads JavaScript modules and external face-recognition models, run it through a local web server instead of opening the HTML file directly.

### Option 1: Python

```bash
python3 -m http.server 8000
```

Then open:

```text
http://localhost:8000
```

## How to use with Google Drive

1. Put your photos inside one Google Drive folder.
2. Make that folder public or shared so files can be listed and read.
3. In Google Cloud, enable the Google Drive API.
4. Create an API key.
5. Open the app, upload the reference photo, paste the folder link, paste the API key, and click `Find Matching Photos`.

## Local upload mode

If you do not want to use Google Drive yet, you can upload multiple local photos in the `Optional: local photos instead of Google Drive` field and test the face matching that way.

## Notes and limitations

- Best results happen when the reference face is clear, front-facing, and not blurry.
- Very large folders may take time because every image is scanned in the browser.
- Face matching uses an approximate distance threshold, so you may need to adjust sensitivity.
- Some Google Drive sharing setups may block direct image downloads even when the folder link is visible.
