type Layer = {
	canvas: HTMLCanvasElement
	theme: string
	inks: [string, string]
	image: HTMLImageElement
	tones: Float32Array
	mask: Float32Array
}

const PITCH = 6
const STEP = 5
const FRAME_MS = 1000 / 30
const MAX_HALF = PITCH * 0.43
const MIN_HALF = 0.1

export function mountEngraving(host: HTMLElement) {
	const [focusX, focusY] = (host.dataset.focus ?? '0.5,0.5').split(',').map(Number)
	const water = (host.dataset.water ?? '').split(',').map(Number)
	const fade = Number(host.dataset.fade ?? 0.3)
	const text = host.dataset.text ?? ''
	const floor = Number(host.dataset.floor ?? 0)
	const moves = Boolean(text) || water[3] > water[1]
	const still = window.matchMedia('(prefers-reduced-motion: reduce)')
	const root = document.documentElement

	const layers: Layer[] = [...host.querySelectorAll('canvas')].map((canvas) => {
		const image = new Image()
		image.src = canvas.dataset.src!
		return {
			canvas,
			image,
			theme: canvas.dataset.theme!,
			inks: canvas.dataset.inks!.split(',') as [string, string],
			tones: new Float32Array(),
			mask: new Float32Array(),
		}
	})

	let width = 0
	let height = 0
	let dpr = 1
	let cols = 0
	let rows = 0
	let region = { x0: 0, x1: 0, y0: 0, y1: 0 }
	let frame = 0
	let last = 0
	let time = 0
	let visible = true
	let alive = true

	function measure(layer: Layer) {
		if (!layer.image.naturalWidth || !width || !height) return
		const { naturalWidth: iw, naturalHeight: ih } = layer.image
		const spanX = cols * STEP
		const spanY = rows * PITCH
		const scale = Math.max(spanX / iw, spanY / ih)
		const w = iw * scale
		const h = ih * scale
		const x = Math.min(0, Math.max(spanX - w, width / 2 - w * focusX))
		const y = Math.min(0, Math.max(spanY - h, height / 2 - h * focusY))
		region = {
			x0: (x + w * (water[0] || 0)) / STEP,
			y0: (y + h * (water[1] || 0)) / PITCH,
			x1: (x + w * (water[2] || 0)) / STEP,
			y1: (y + h * (water[3] || 0)) / PITCH,
		}

		const scratch = document.createElement('canvas')
		scratch.width = cols
		scratch.height = rows
		const ctx = scratch.getContext('2d', { willReadFrequently: true })!
		ctx.imageSmoothingQuality = 'high'
		ctx.drawImage(layer.image, x / STEP, y / PITCH, w / STEP, h / PITCH)
		const rgba = ctx.getImageData(0, 0, cols, rows).data
		const tones = new Float32Array(cols * rows)
		const mask = new Float32Array(cols * rows)
		for (let i = 0; i < tones.length; i++) {
			tones[i] = rgba[i * 4] * 0.3 + rgba[i * 4 + 1] * 0.59 + rgba[i * 4 + 2] * 0.11
			mask[i] = rgba[i * 4 + 3] / 255
		}
		const sorted = tones.slice().sort()
		const low = sorted[Math.floor(sorted.length * 0.02)]
		const high = sorted[Math.floor(sorted.length * 0.98)]
		for (let i = 0; i < tones.length; i++) {
			const tone = Math.min(1, Math.max(0, (tones[i] - low) / (high - low || 1)))
			tones[i] = layer.theme === 'light' ? 1 - tone * (1 - floor) : tone
		}
		if (text) reflect(tones, letter(tones))
		layer.tones = tones
		layer.mask = mask

		layer.canvas.width = Math.round(width * dpr)
		layer.canvas.height = Math.round(height * dpr)
		paint(layer)
		layer.canvas.dataset.ready = ''
	}

	function letter(tones: Float32Array) {
		const horizon = Math.round(region.y0)
		const scratch = document.createElement('canvas')
		scratch.width = cols
		scratch.height = rows
		const ctx = scratch.getContext('2d', { willReadFrequently: true })!
		const size = Math.min(width * 0.45, horizon * PITCH * 1.05)
		ctx.scale(1 / STEP, 1 / PITCH)
		ctx.font = `600 ${size}px Geist, sans-serif`
		ctx.textAlign = 'center'
		ctx.fillText(text, width / 2, horizon * PITCH)
		const rgba = ctx.getImageData(0, 0, cols, rows).data
		for (let i = 0; i < tones.length; i++) {
			const ink = rgba[i * 4 + 3] / 255
			tones[i] = tones[i] * 0.45 * (1 - ink) + ink
		}
		return horizon
	}

	function reflect(tones: Float32Array, horizon: number) {
		for (let y = horizon; y < rows; y++) {
			const from = Math.max(0, 2 * horizon - 1 - y) * cols
			for (let x = 0; x < cols; x++) tones[y * cols + x] = tones[from + x] * 0.6
		}
		region = { x0: 0, x1: cols, y0: horizon, y1: rows }
	}

	function trace(ctx: CanvasRenderingContext2D, halves: Float32Array, y: number) {
		let start = -1
		for (let x = 0; x <= cols; x++) {
			const on = x < cols && halves[x] > MIN_HALF
			if (on && start < 0) start = x
			if (on || start < 0) continue
			const left = Math.max(0, start - 1)
			const right = Math.min(cols - 1, x)
			ctx.moveTo(left * STEP, y)
			for (let i = start; i < x; i++) ctx.lineTo(i * STEP, y - halves[i])
			ctx.lineTo(right * STEP, y)
			for (let i = x - 1; i >= start; i--) ctx.lineTo(i * STEP, y + halves[i])
			ctx.closePath()
			start = -1
		}
	}

	function paint(layer: Layer) {
		const { tones, mask, inks } = layer
		if (!tones.length) return
		const ctx = layer.canvas.getContext('2d')!
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
		ctx.clearRect(0, 0, width, height)
		const halves = new Float32Array(cols)
		const light = layer.theme === 'light'

		for (let ink = 0; ink < 2; ink++) {
			ctx.beginPath()
			for (let y = 0; y < rows; y++) {
				const depth = y - region.y0
				const wet = depth >= 0 && y < region.y1
				const sway = wet
					? Math.sin(depth * 0.7 - time * 1.7) * (0.7 + depth * 0.06) +
						Math.sin(depth * 0.27 + time * 0.9) * 0.6
					: 0
				const keep = Math.min(1, (rows - y - 0.5) / (rows * fade))
				for (let x = 0; x < cols; x++) {
					const shift = wet && x >= region.x0 && x < region.x1 ? sway : 0
					const at = Math.min(cols - 1, Math.max(0, x + shift))
					const from = Math.floor(at)
					const to = Math.min(cols - 1, from + 1)
					const mix = at - from
					const tone = tones[y * cols + from] * (1 - mix) + tones[y * cols + to] * mix
					const cover = ink
						? Math.max(0, (tone - 0.5) * 2) * 0.95
						: light
							? tone * 1.35
							: 0.1 + tone * 1.2
					halves[x] = Math.min(1, cover) * MAX_HALF * keep * mask[y * cols + x]
				}
				trace(ctx, halves, (y + 0.5) * PITCH)
			}
			ctx.fillStyle = inks[ink]
			ctx.fill()
		}
	}

	function resize() {
		width = host.clientWidth
		height = host.clientHeight
		dpr = Math.min(2, window.devicePixelRatio || 1)
		cols = Math.ceil(width / STEP) + 1
		rows = Math.ceil(height / PITCH)
		for (const layer of layers) measure(layer)
	}

	function tick(now: number) {
		frame = requestAnimationFrame(tick)
		if (now - last < FRAME_MS - 2) return
		time += Math.min(now - last, 120) / 1000
		last = now
		const theme = root.getAttribute('data-theme')
		const layer = layers.find((l) => l.theme === theme)
		if (layer) paint(layer)
	}

	function update() {
		cancelAnimationFrame(frame)
		if (alive && visible && moves && !still.matches) frame = requestAnimationFrame(tick)
	}

	for (const layer of layers) {
		Promise.all([layer.image.decode(), text && document.fonts.load('600 100px Geist', text)])
			.then(() => alive && measure(layer))
			.catch(() => {})
	}

	const resizer = new ResizeObserver(resize)
	resizer.observe(host)
	const watcher = new IntersectionObserver(([entry]) => {
		visible = entry.isIntersecting
		update()
	})
	watcher.observe(host)
	still.addEventListener('change', update)

	return () => {
		alive = false
		cancelAnimationFrame(frame)
		resizer.disconnect()
		watcher.disconnect()
		still.removeEventListener('change', update)
	}
}
