const cleanups = new WeakMap<HTMLVideoElement, () => void>()

export function loadCaseVideoPoster(video: HTMLVideoElement, start: HTMLButtonElement, src: string): void {
  const preview = document.createElement('video')
  preview.preload = 'auto'
  preview.muted = true
  preview.playsInline = true
  let timeout: ReturnType<typeof setTimeout> | undefined
  const observer = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return
    observer.disconnect()
    preview.src = src
    preview.load()
    timeout = setTimeout(cleanup, 15000)
  })

  function cleanup(): void {
    observer.disconnect()
    clearTimeout(timeout)
    preview.onloadeddata = null
    preview.onerror = null
    preview.removeAttribute('src')
    preview.load()
    video.removeEventListener('play', cleanup)
    cleanups.delete(video)
  }

  preview.onloadeddata = () => {
    try {
      const canvas = document.createElement('canvas')
      const scale = Math.min(1, 1280 / preview.videoWidth)
      canvas.width = Math.round(preview.videoWidth * scale)
      canvas.height = Math.round(preview.videoHeight * scale)
      canvas.getContext('2d')!.drawImage(preview, 0, 0, canvas.width, canvas.height)
      video.poster = canvas.toDataURL('image/jpeg', 0.85)
      start.classList.add('has-poster')
    } catch {
      // A failed cover must not prevent playback of the original video.
    } finally {
      cleanup()
    }
  }
  preview.onerror = cleanup
  video.addEventListener('play', cleanup)
  cleanups.set(video, cleanup)
  observer.observe(video)
}

export function cancelCaseVideoPoster(video: HTMLVideoElement): void {
  cleanups.get(video)?.()
}
