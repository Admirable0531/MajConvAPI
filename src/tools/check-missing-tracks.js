// tools/check-missing-tracks.js
import fs from "fs";
import path from "path";

const resourcesDir = path.join("../resources");

function checkFolders() {
  if (!fs.existsSync(resourcesDir)) {
    console.error("❌ resources folder not found at:", resourcesDir);
    process.exit(1);
  }

  const folders = fs.readdirSync(resourcesDir, { withFileTypes: true })
    .filter(dirent => dirent.isDirectory())
    .map(dirent => dirent.name);

  let missing = [];

  for (const folder of folders) {
    const trackPath = path.join(resourcesDir, folder, "track.mp3");
    if (!fs.existsSync(trackPath)) {
      missing.push(folder);
    }
  }

  if (missing.length === 0) {
    console.log("✅ All folders contain track.mp3");
  } else {
    console.log("⚠️ Missing track.mp3 in these folders:");
    missing.forEach(folder => console.log(" -", folder));
  }
}

checkFolders();
