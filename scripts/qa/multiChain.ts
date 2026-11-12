declare global { interface Window { multiChain?: { images: string[]; dimensions: (src: string) => Promise<{ w: number; h: number } | null> } } }
const images = ['#ff0000', '#0000ff', '#00ff00'].map(color => { const c = document.createElement('canvas'); c.width = 32; c.height = 24; const ctx = c.getContext('2d')!; ctx.fillStyle = color; ctx.fillRect(0, 0, 32, 24); return c.toDataURL('image/png'); });
window.multiChain = { images, async dimensions(src) { const image = new Image(); try { await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = reject; image.src = src; }); return image.naturalWidth && image.naturalHeight ? { w: image.naturalWidth, h: image.naturalHeight } : null; } catch { return null; } } };
export {};
