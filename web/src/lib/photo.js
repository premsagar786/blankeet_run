/**
 * Downscale an uploaded image in the browser before sending it to the API.
 * DynamoDB items are capped at 400 KB; keeping photos under ~170 KB leaves
 * room for the rest of the donation record.
 */
export function fileToPhotoDataUrl(file, { maxWidth = 1000, maxBytes = 170000 } = {}) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('Choose an image first.'));
      return;
    }
    if (!String(file.type || '').startsWith('image/')) {
      reject(new Error('That file is not an image.'));
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      reject(new Error('That image is larger than 12 MB. Choose a smaller one.'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('That file could not be read.'));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error('That image could not be decoded.'));
      image.onload = () => {
        const scale = Math.min(1, maxWidth / image.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));

        const context = canvas.getContext('2d');
        if (!context) {
          reject(new Error('This browser could not prepare the photo.'));
          return;
        }
        context.drawImage(image, 0, 0, canvas.width, canvas.height);

        let quality = 0.78;
        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        while (dataUrl.length > maxBytes && quality > 0.36) {
          quality -= 0.08;
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }

        if (dataUrl.length > maxBytes) {
          reject(new Error('That photo is still too large after resizing. Try a smaller image.'));
          return;
        }
        resolve(dataUrl);
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
