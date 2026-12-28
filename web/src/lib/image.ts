// 올리기 전에 브라우저에서 사진 크기 줄이기 (에덴 쇼핑몰과 같은 방식)
// 관리자 사진: 서버 한도 8MB → 넘으면 JPG 로 줄여요. 후기 사진: 긴 변 1600px 이하, 5MB 이하.
export const UPLOAD_LIMIT = 7.5 * 1024 * 1024
export const REVIEW_PHOTO_LIMIT = 4.5 * 1024 * 1024

async function toJpeg(bmp: ImageBitmap, scale0: number, limit: number, q: [number, number], name: string) {
  let scale = scale0
  for (let i = 0; i < 4; i++) {
    const w = Math.max(1, Math.round(bmp.width * scale))
    const h = Math.max(1, Math.round(bmp.height * scale))
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const g = c.getContext('2d')!
    g.fillStyle = '#ffffff'
    g.fillRect(0, 0, w, h)
    g.drawImage(bmp, 0, 0, w, h)
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', i === 0 ? q[0] : q[1]))
    if (blob && blob.size <= limit) return new File([blob], name, { type: 'image/jpeg' })
    scale *= 0.8
  }
  return null
}

export async function shrinkIfBig(file: File): Promise<File> {
  if (file.size <= UPLOAD_LIMIT || file.type === 'image/gif') return file
  let bmp: ImageBitmap
  try {
    bmp = await createImageBitmap(file)
  } catch {
    return file
  }
  try {
    const scale = Math.min(1, 12000 / Math.max(bmp.width, bmp.height), Math.sqrt(16e6 / (bmp.width * bmp.height)))
    return (await toJpeg(bmp, scale, UPLOAD_LIMIT, [0.9, 0.8], `${file.name.replace(/\.[^.]+$/, '')}.jpg`)) ?? file
  } finally {
    bmp.close?.()
  }
}

export async function prepareReviewPhoto(file: File): Promise<File> {
  if (file.type === 'image/gif') throw new Error('GIF 는 올릴 수 없어요. JPG, PNG, WEBP 사진을 골라 주세요.')
  let bmp: ImageBitmap
  try {
    bmp = await createImageBitmap(file)
  } catch {
    return file
  }
  try {
    const big = Math.max(bmp.width, bmp.height) > 1600
    if (!big && file.size <= 1.5 * 1024 * 1024) return file
    return (await toJpeg(bmp, Math.min(1, 1600 / Math.max(bmp.width, bmp.height)), REVIEW_PHOTO_LIMIT, [0.86, 0.75], 'review.jpg')) ?? file
  } finally {
    bmp.close?.()
  }
}
