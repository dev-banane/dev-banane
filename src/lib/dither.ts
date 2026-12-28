type Layer = {
	canvas: HTMLCanvasElement
	theme: string
	ramp: Uint32Array
	image: HTMLImageElement
	luma: Uint8ClampedArray
	pixels: Uint32Array
	data: ImageData | null
}

const BAYER = (() => {
	let grid = [[0]]
	for (let step = 0; step < 3; step++) {
		const n = grid.length
		grid = Array.from({ length: n * 2 }, (_, y) =>
			Array.from(
				{ length: n * 2 },
				(_, x) =>
					4 * grid[y % n][x % n] +
					[
						[0, 2],
						[3, 1],
					][y < n ? 0 : 1][x < n ? 0 : 1]
			)
		)
	}
	return Float32Array.from(grid.flat(), (v) => (v + 0.5) / 64)
})()

const DOT = 3
const FRAME_MS = 1000 / 12

function toPixel(hex: string) {
	const n = parseInt(hex.slice(1), 16)
	return ((255 << 24) | ((n & 255) << 16) | (n & 0xff00) | (n >> 16)) >>> 0
}

export function mountDither(host: HTMLElement) {
	const [focusX, focusY] = (host.dataset.focus ?? '0.5,0.5').split(',').map(Number)
	const water = (host.dataset.water ?? '').split(',').map(Number)
	const fade = Number(host.dataset.fade ?? 0.3)
	const still = window.matchMedia('(prefers-reduced-motion: reduce)')
	const root = document.documentElement

	const layers: Layer[] = [...host.querySelectorAll('canvas')].map((canvas) => {
		const image = new Image()
		image.src = canvas.dataset.src!
		return {
			canvas,
			image,
			theme: canvas.dataset.theme!,
			ramp: Uint32Array.from(canvas.dataset.ramp!.split(','), toPixel),
			luma: new Uint8ClampedArray(),
			pixels: new Uint32Array(),
			data: null,
		}
	})

	let cols = 0
	let rows = 0
	let region = { x0: 0, x1: 0, y0: 0, y1: 0 }
	let frame = 0
	let last = 0
	let time = 0
	let visible = true
	let alive = true

	function measure(layer: Layer) {
		if (!layer.image.naturalWidth || !cols || !rows) return
		const { naturalWidth: iw, naturalHeight: ih } = layer.image
		const scale = Math.max(cols / iw, rows / ih)
		const w = iw * scale
		const h = ih * scale
		const x = Math.min(0, Math.max(cols - w, cols / 2 - w * focusX))
		const y = Math.min(0, Math.max(rows - h, rows / 2 - h * focusY))
		region = {
			x0: Math.max(0, Math.floor(x + w * (water[0] || 0))),
			y0: Math.max(0, Math.ceil(y + h * (water[1] || 0))),
			x1: Math.min(cols, Math.ceil(x + w * (water[2] || 0))),
			y1: Math.min(rows, Math.ceil(y + h * (water[3] || 0))),
		}

		const scratch = document.createElement('canvas')
		scratch.width = cols
		scratch.height = rows
		const ctx = scratch.getContext('2d', { willReadFrequently: true })!
		ctx.imageSmoothingQuality = 'high'
		ctx.drawImage(layer.image, x, y, w, h)
		const rgba = ctx.getImageData(0, 0, cols, rows).data
		layer.luma = new Uint8ClampedArray(cols * rows)
		for (let i = 0; i < layer.luma.length; i++) layer.luma[i] = rgba[i * 4]

		layer.canvas.width = cols
		layer.canvas.height = rows
		layer.data = new ImageData(cols, rows)
		layer.pixels = new Uint32Array(layer.data.data.buffer)
		paint(layer, 0, rows)
		layer.canvas.dataset.ready = ''
	}

	function paint(layer: Layer, from: number, to: number) {
		if (!layer.data) return
		const { luma, pixels, ramp } = layer
		const top = ramp.length - 1
		for (let y = from; y < to; y++) {
			const depth = y - region.y0
			const wet = y >= region.y0 && y < region.y1
			const sway = wet
				? Math.round(
						Math.sin(depth * 0.85 - time * 1.9) * (0.5 + depth * 0.035) +
							Math.sin(depth * 0.31 + time * 1.1) * 0.6
					)
				: 0
			const keep = Math.min(1, (rows - y - 1) / (rows * fade))
			for (let x = 0; x < cols; x++) {
				const i = y * cols + x
				const threshold = BAYER[(y & 7) * 8 + (x & 7)]
				if (keep < threshold) {
					pixels[i] = 0
					continue
				}
				const shift = wet && x >= region.x0 && x < region.x1 ? sway : 0
				const sx = Math.min(cols - 1, Math.max(0, x + shift))
				pixels[i] = ramp[Math.min(top, Math.floor((luma[y * cols + sx] / 255) * top + threshold))]
			}
		}
		layer.canvas.getContext('2d')!.putImageData(layer.data, 0, 0, 0, from, cols, to - from)
	}

	function resize() {
		const dpr = window.devicePixelRatio || 1
		const cell = Math.max(1, Math.round(DOT * dpr)) / dpr
		cols = Math.ceil(host.clientWidth / cell)
		rows = Math.ceil(host.clientHeight / cell)
		for (const layer of layers) {
			layer.canvas.style.width = `${cols * cell}px`
			layer.canvas.style.height = `${rows * cell}px`
			measure(layer)
		}
	}

	function tick(now: number) {
		frame = requestAnimationFrame(tick)
		if (now - last < FRAME_MS) return
		time += Math.min(now - last, 120) / 1000
		last = now
		const theme = root.getAttribute('data-theme')
		const layer = layers.find((l) => l.theme === theme)
		if (layer && region.y1 > region.y0) paint(layer, region.y0, region.y1)
	}

	function update() {
		cancelAnimationFrame(frame)
		if (alive && visible && !still.matches) frame = requestAnimationFrame(tick)
	}

	for (const layer of layers) {
		layer.image
			.decode()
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
