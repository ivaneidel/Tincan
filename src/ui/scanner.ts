import jsQR from 'jsqr'

/** Reads a QR code from a still photo, for places that block the live camera (plain http, some in-app browsers). */
export async function readPhoto(file: Blob): Promise<string | null> {
  const img = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  try {
    // No single size suits both a code that fills the photo and one that is far away.
    for (const size of [800, 1400, 2200, 500]) {
      const scale = Math.min(1, size / Math.max(img.width, img.height))
      canvas.width = Math.round(img.width * scale)
      canvas.height = Math.round(img.height * scale)
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      const found = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)
      if (found?.data) return found.data
    }
    return null
  } finally { img.close() }
}

/** Reads QR codes from the camera until `onCode` returns true. jsQR because iOS has no built-in reader. */
export async function startScanner(video: HTMLVideoElement, onCode: (text: string) => boolean): Promise<() => void> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } })
  video.srcObject = stream
  video.muted = true
  video.playsInline = true
  await video.play().catch(() => {})
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  let timer: ReturnType<typeof setTimeout>, stopped = false
  const stop = () => { stopped = true; clearTimeout(timer); stream.getTracks().forEach(t => t.stop()); video.srcObject = null }
  const look = () => {
    if (stopped) return
    if (video.videoWidth) {
      const scale = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight))
      canvas.width = Math.round(video.videoWidth * scale)
      canvas.height = Math.round(video.videoHeight * scale)
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      const found = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: 'dontInvert' })
      if (found?.data && onCode(found.data)) return stop()
    }
    timer = setTimeout(look, 120)
  }
  look()
  return stop
}
