const MODEL_URL = "https://justadudewhohacks.github.io/face-api.js/models";

const referenceInput = document.getElementById("referenceInput");
const referencePreview = document.getElementById("referencePreview");
const referenceEmptyState = document.getElementById("referenceEmptyState");
const folderLinkInput = document.getElementById("folderLinkInput");
const apiKeyInput = document.getElementById("apiKeyInput");
const localFilesInput = document.getElementById("localFilesInput");
const thresholdInput = document.getElementById("thresholdInput");
const thresholdValue = document.getElementById("thresholdValue");
const analyzeButton = document.getElementById("analyzeButton");
const resultsGrid = document.getElementById("resultsGrid");
const statusLog = document.getElementById("statusLog");
const checkedCount = document.getElementById("checkedCount");
const matchCount = document.getElementById("matchCount");
const skippedCount = document.getElementById("skippedCount");

let referenceDescriptor = null;
let modelsLoaded = false;
let activeReferenceObjectUrl = null;

thresholdInput.addEventListener("input", () => {
  thresholdValue.textContent = Number(thresholdInput.value).toFixed(2);
});

referenceInput.addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  if (!file) {
    return;
  }

  if (activeReferenceObjectUrl) {
    URL.revokeObjectURL(activeReferenceObjectUrl);
  }

  activeReferenceObjectUrl = URL.createObjectURL(file);
  referencePreview.src = activeReferenceObjectUrl;
  referencePreview.classList.remove("hidden");
  referenceEmptyState.classList.add("hidden");
  referenceDescriptor = null;

  resetStatus();
  addStatus("Reference photo selected. The face descriptor will be generated during search.");
});

analyzeButton.addEventListener("click", async () => {
  analyzeButton.disabled = true;
  clearResults();
  resetStatus();

  try {
    await ensureModelsLoaded();
    const referenceFile = referenceInput.files?.[0];

    if (!referenceFile) {
      throw new Error("Please upload a reference photo first.");
    }

    addStatus("Preparing the reference face...");
    referenceDescriptor = await buildReferenceDescriptor(referencePreview);

    const threshold = Number(thresholdInput.value);
    const localFiles = Array.from(localFilesInput.files ?? []);
    const folderLink = folderLinkInput.value.trim();
    const apiKey = apiKeyInput.value.trim();

    let candidates = [];

    if (folderLink) {
      if (!apiKey) {
        throw new Error("Please provide a Google Drive API key for folder scanning.");
      }

      addStatus("Reading Google Drive folder contents...");
      const folderId = extractFolderId(folderLink);
      candidates = await getDriveImages(folderId, apiKey);
      addStatus(`Found ${candidates.length} image file(s) in Google Drive.`);
    }

    if (localFiles.length > 0) {
      addStatus(`Adding ${localFiles.length} local image file(s) to the scan.`);
      candidates = candidates.concat(
        localFiles.map((file, index) => ({
          id: `local-${index}`,
          name: file.name,
          source: "Local upload",
          file,
        })),
      );
    }

    if (candidates.length === 0) {
      throw new Error("Add a Google Drive folder or choose local image files to scan.");
    }

    addStatus(`Scanning ${candidates.length} candidate image(s)...`);
    const stats = { checked: 0, matches: 0, skipped: 0 };
    const matches = [];

    for (const candidate of candidates) {
      const result = await evaluateCandidate(candidate, threshold);
      stats.checked += 1;
      updateCounterValues(stats);

      if (result.status === "match") {
        stats.matches += 1;
        matches.push(result);
        renderMatch(result);
        addStatus(`Match found in "${result.name}" with best distance ${result.bestDistance.toFixed(3)}.`);
      } else {
        stats.skipped += 1;
        const reason = result.reason || "No similar face detected.";
        addStatus(`Skipped "${result.name}": ${reason}`);
      }

      updateCounterValues(stats);
    }

    if (matches.length === 0) {
      resultsGrid.innerHTML =
        '<div class="empty-results">No matching photos found. Try a clearer reference photo or increase the sensitivity slightly.</div>';
    } else {
      addStatus(`Finished. ${matches.length} matching photo(s) found.`);
    }
  } catch (error) {
    addStatus(error.message, true);
  } finally {
    analyzeButton.disabled = false;
  }
});

async function ensureModelsLoaded() {
  if (modelsLoaded) {
    return;
  }

  addStatus("Loading face recognition models...");

  await Promise.all([
    faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
    faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
    faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
  ]);

  modelsLoaded = true;
  addStatus("Face recognition models loaded.");
}

async function buildReferenceDescriptor(imageElement) {
  const detection = await faceapi
    .detectSingleFace(imageElement, new faceapi.TinyFaceDetectorOptions())
    .withFaceLandmarks()
    .withFaceDescriptor();

  if (!detection) {
    throw new Error("No clear face was found in the reference photo. Please upload another image.");
  }

  return detection.descriptor;
}

async function getDriveImages(folderId, apiKey) {
  const query = `'${folderId}' in parents and mimeType contains 'image/' and trashed = false`;
  const url = new URL("https://www.googleapis.com/drive/v3/files");
  url.searchParams.set("q", query);
  url.searchParams.set("fields", "files(id,name,mimeType)");
  url.searchParams.set("pageSize", "1000");
  url.searchParams.set("key", apiKey);

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error("Unable to read the Google Drive folder. Check that the folder is public and the API key is valid.");
  }

  const data = await response.json();
  return (data.files || []).map((file) => ({
    id: file.id,
    name: file.name,
    source: "Google Drive",
    apiKey,
  }));
}

async function evaluateCandidate(candidate, threshold) {
  try {
    const imageElement = await loadCandidateImage(candidate);

    const detections = await faceapi
      .detectAllFaces(imageElement, new faceapi.TinyFaceDetectorOptions())
      .withFaceLandmarks()
      .withFaceDescriptors();

    if (!detections.length) {
      return { status: "skip", name: candidate.name, reason: "No face detected." };
    }

    const distances = detections.map((detection) =>
      faceapi.euclideanDistance(referenceDescriptor, detection.descriptor),
    );
    const bestDistance = Math.min(...distances);
    const matchedFaces = distances.filter((distance) => distance <= threshold).length;

    if (matchedFaces > 0) {
      return {
        status: "match",
        id: candidate.id,
        name: candidate.name,
        source: candidate.source,
        previewSrc: imageElement.src,
        matchedFaces,
        totalFaces: detections.length,
        bestDistance,
      };
    }

    return {
      status: "skip",
      name: candidate.name,
      reason: `Best face distance ${bestDistance.toFixed(3)} is above threshold ${threshold.toFixed(2)}.`,
    };
  } catch (error) {
    return { status: "skip", name: candidate.name, reason: error.message };
  }
}

async function loadCandidateImage(candidate) {
  if (candidate.file) {
    const localUrl = URL.createObjectURL(candidate.file);
    return createImageElement(localUrl);
  }

  const mediaUrl = new URL(`https://www.googleapis.com/drive/v3/files/${candidate.id}`);
  mediaUrl.searchParams.set("alt", "media");
  mediaUrl.searchParams.set("key", candidate.apiKey);

  const response = await fetch(mediaUrl);
  if (!response.ok) {
    throw new Error("Could not download image data from Google Drive.");
  }

  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  return createImageElement(objectUrl);
}

function createImageElement(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Image could not be loaded for face detection."));
    image.src = src;
  });
}

function extractFolderId(input) {
  const folderMatch = input.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (folderMatch) {
    return folderMatch[1];
  }

  if (/^[a-zA-Z0-9_-]+$/.test(input)) {
    return input;
  }

  throw new Error("Google Drive folder link is not in a recognized format.");
}

function renderMatch(match) {
  if (resultsGrid.querySelector(".empty-results")) {
    resultsGrid.innerHTML = "";
  }

  const card = document.createElement("article");
  card.className = "result-card";
  card.innerHTML = `
    <img src="${match.previewSrc}" alt="${escapeHtml(match.name)}" />
    <div class="result-copy">
      <h3>${escapeHtml(match.name)}</h3>
      <div class="result-meta">
        <span class="pill">${escapeHtml(match.source)}</span>
        <span class="pill">${match.matchedFaces} matched face(s)</span>
        <span class="pill">${match.totalFaces} face(s) detected</span>
        <span class="pill">distance ${match.bestDistance.toFixed(3)}</span>
      </div>
    </div>
  `;

  resultsGrid.appendChild(card);
}

function addStatus(message, isError = false) {
  const line = document.createElement("p");
  line.textContent = message;

  if (isError) {
    line.classList.add("status-error");
  }

  statusLog.appendChild(line);
  statusLog.scrollTop = statusLog.scrollHeight;
}

function clearResults() {
  resultsGrid.innerHTML =
    '<div class="empty-results">The app is scanning your photos now.</div>';
}

function resetStatus() {
  statusLog.innerHTML = "";
  updateCounterValues({ checked: 0, matches: 0, skipped: 0 });
}

function updateCounterValues(stats) {
  checkedCount.textContent = String(stats.checked);
  matchCount.textContent = String(stats.matches);
  skippedCount.textContent = String(stats.skipped);
}

function escapeHtml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
