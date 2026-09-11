<template>
  <div
    ref="viewRef"
    class="radar-scan"
    role="img"
    aria-label="圆形雷达扫描图：扫描线按真实雷达方位与角速度推算，回波按径向数据上图。"
  />
</template>

<script setup>
/**
 * CRT 雷达扫描。扫描针由 az / startTime / omega 外推；回波来自 prodData。
 * 每转过 angleReso 抛一次 az-change，由外部去拉下一条径向。
 */
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { Canvas, Ellipse, Group, Leafer, Line } from 'leafer-ui'
import { ReverseRadialPainter } from '../../service/painter/ReverseRadialPainter.js'

const props = defineProps({
  /** ProdRadialParser.parse 的结果，只用来画回波。 */
  prodData: {
    type: [Object, Array],
    default: null
  },
  /** 色标；不传则为空，回波不上色。 */
  colors: {
    type: Array,
    default: () => []
  },
  /** 雷达扫到的方位（度，气象：0=北，顺时针）；与 startTime 成对。 */
  az: {
    type: Number,
    default: 0
  },
  /** 扫描角速度（度/秒）。 */
  omega: {
    type: Number,
    default: 0
  },
  /** 雷达扫到 az 的时间戳（秒）。 */
  startTime: {
    type: Number,
    default: 0
  },
  /** 角度分辨率（度）。扫描针每转过这么多再通知外部更新产品。 */
  angleReso: {
    type: Number,
    default: 0
  },
  /** false 时停针、停拉数，并清掉回波。 */
  running: {
    type: Boolean,
    default: true
  }
})

const emit = defineEmits(['az-change'])

const viewRef = ref(null)

/** 回波 / 外圈主色。 */
const SCOPE_GREEN = '#2aff4a'
/** 内圈描边。 */
const RING_STROKE = 'rgba(42, 255, 74, 0.38)'
/** 十字线描边。 */
const CROSS_STROKE = 'rgba(42, 255, 74, 0.55)'
/** 扫描线后方余晖扇区角度（度）。 */
const TRAIL_DEG = 48
/** 等距同心圆数量。 */
const RING_COUNT = 5
/** 度转弧度。气象方位还要再减 90° 才对齐 Canvas。 */
const DEG2RAD = Math.PI / 180
/** 雷达半径占视口短边的比例。 */
const SCOPE_RATIO = 0.46

/** 场景根节点，挂载后才建，因为要绑到真实 DOM。 */
let leafer
/** 原点放在视口中心，子节点用相对坐标。 */
let world
/** 等距距离环，节点只创建一次。 */
let rings
/** 基本反射率层，位于扫描余晖之下。 */
let echoView
/** 余晖与扫描线单独一层，避免每帧重建矢量节点。 */
let sweepView
/** CRT 十字横线。 */
let crossH
/** CRT 十字竖线。 */
let crossV
/** 解压径向并做屏幕空间光栅化。 */
let painter
/** 持久 PPI：新径向叠加上去，旧回波在此衰减。 */
let ppi
let ppiCtx
/** 单次光栅输出，再合成到 ppi，避免 putImageData 擦掉已有回波。 */
let scratchCanvas
let scratchCtx
/** 视口变化时重算 CRT 半径和画布尺寸。 */
let resizeObserver
/** 到点抛 az-change；间隔由 angleReso / omega 算出。 */
let azChangeTimer = 0

/** az 是此刻针位；originAz + startTime 是锚点（秒），每帧用墙钟外推。 */
const scan = { az: 0, originAz: 0, omega: 0, startTime: 0 }
/** pendingRadials 待画；lastFadeTs / fadeRemain 只给余晖。画面留在 ppi 上。 */
const echo = {
  pendingRadials: [],
  lastFadeTs: 0,
  fadeRemain: 0
}

/** 转一圈耗时由角速度反推，给余晖用。 */
function periodMs() {
  return scan.omega > 0 ? (360 / scan.omega) * 1000 : 8000
}

/** 回波从点亮到消失的时间，短于一圈，下一圈扫到前应已看不见。 */
function fadeMs() {
  return periodMs() * 0.5
}

/** 从锚点起按角速度推到现在该在哪。startTime 是秒。 */
function currentAzimuth() {
  const elapsed = Date.now() / 1000 - scan.startTime
  return ((scan.originAz + scan.omega * elapsed) % 360 + 360) % 360
}

function latestProdData() {
  const data = props.prodData
  return Array.isArray(data) ? data.at(-1) : data
}

function syncScanClock() {
  scan.originAz = ((Number(props.az) % 360) + 360) % 360
  scan.omega = Number(props.omega) || 0
  scan.startTime = Number(props.startTime) || 0
  // 关掉时 startTime 会被清成 0，不能再用墙钟外推。
  scan.az = props.running ? currentAzimuth() : scan.originAz
  if (leafer) scheduleAzChange()
}

/** 下一次通知外部 = 再转过一个 angleReso 所需的时间。 */
function scheduleAzChange() {
  clearTimeout(azChangeTimer)
  const beamWidth = props.angleReso
  if (!props.running || !leafer || !(beamWidth > 0) || !(scan.omega > 0)) return
  const intervalMs = (beamWidth / scan.omega) * 1000
  const delayMs = intervalMs - ((Date.now() - scan.startTime * 1000) % intervalMs)
  azChangeTimer = setTimeout(() => {
    if (!leafer || !props.running) return
    scan.az = currentAzimuth()
    emit('az-change', scan.az)
    scheduleAzChange()
  }, delayMs)
}

/** 关掉时擦掉 PPI，避免下次开启叠在旧回波上。 */
function resetEcho() {
  clearTimeout(azChangeTimer)
  echo.pendingRadials.length = 0
  echo.lastFadeTs = 0
  echo.fadeRemain = 0
  if (ppi?.width) ppiCtx.clearRect(0, 0, ppi.width, ppi.height)
  if (scratchCanvas?.width) scratchCtx.clearRect(0, 0, scratchCanvas.width, scratchCanvas.height)
  if (leafer) render(0)
}

/** 按当前半径同步距离环，节点只创建一次。 */
function syncRings(radius) {
  if (!rings.children.length) {
    for (let i = 0; i < RING_COUNT; i++) {
      rings.add(new Ellipse({ around: 'center', fill: 'transparent' }))
    }
  }
  rings.children.forEach((ring, i) => {
    const isOuter = i === RING_COUNT - 1
    const size = ((radius * 2) / RING_COUNT) * (i + 1)
    ring.width = size
    ring.height = size
    ring.stroke = isOuter ? SCOPE_GREEN : RING_STROKE
    ring.strokeWidth = isOuter ? 2 : 1
  })
}

/** 绘制扫描余晖扇区和领先扫描线。 */
function paintSweep() {
  const ctx = sweepView?.context
  if (!ctx?.canvas) return
  const { width, height } = ctx.canvas
  const centerX = width / 2
  const centerY = height / 2
  const radius = Math.min(centerX, centerY)
  // 气象方位 0° 朝北 → Canvas 0 朝东，故减 90°。
  const heading = (scan.az - 90) * DEG2RAD
  const trailStart = (scan.az - TRAIL_DEG - 90) * DEG2RAD

  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, width, height)
  ctx.save()
  ctx.beginPath()
  ctx.arc(centerX, centerY, radius, 0, Math.PI * 2)
  ctx.clip()

  if (typeof ctx.createConicGradient === 'function') {
    const span = TRAIL_DEG / 360
    const gradient = ctx.createConicGradient(trailStart, centerX, centerY)
    gradient.addColorStop(0, 'rgba(0, 255, 70, 0)')
    gradient.addColorStop(span * 0.35, 'rgba(0, 255, 70, 0.04)')
    gradient.addColorStop(span * 0.7, 'rgba(0, 255, 70, 0.16)')
    gradient.addColorStop(span * 0.92, 'rgba(42, 255, 74, 0.42)')
    gradient.addColorStop(span * 0.985, 'rgba(140, 255, 150, 0.85)')
    gradient.addColorStop(span, 'rgba(210, 255, 210, 1)')
    gradient.addColorStop(Math.min(1, span + 0.003), 'rgba(0, 255, 70, 0)')
    gradient.addColorStop(1, 'rgba(0, 0, 0, 0)')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, width, height)
  } else {
    ctx.beginPath()
    ctx.moveTo(centerX, centerY)
    ctx.arc(centerX, centerY, radius, trailStart, heading)
    ctx.closePath()
    ctx.fillStyle = 'rgba(42, 255, 74, 0.28)'
    ctx.fill()
  }

  ctx.beginPath()
  ctx.moveTo(centerX, centerY)
  ctx.lineTo(centerX + Math.cos(heading) * radius, centerY + Math.sin(heading) * radius)
  ctx.strokeStyle = '#d8ffd8'
  ctx.lineWidth = Math.max(2, radius * 0.006)
  ctx.shadowColor = SCOPE_GREEN
  ctx.shadowBlur = 10
  ctx.stroke()
  ctx.restore()
  sweepView.paint()
}

/** 按时间线性减 alpha，减到 0 即消失，避免指数衰减留浅影。 */
function fade(dt) {
  if (!(dt > 0) || ppi.width <= 0) return
  echo.fadeRemain += (255 * dt) / fadeMs()
  const drop = echo.fadeRemain | 0
  if (drop <= 0) return
  echo.fadeRemain -= drop
  const image = ppiCtx.getImageData(0, 0, ppi.width, ppi.height)
  const pixels = image.data
  for (let i = 3; i < pixels.length; i += 4) {
    if (pixels[i] === 0) continue
    if (pixels[i] <= drop) {
      pixels[i] = pixels[i - 1] = pixels[i - 2] = pixels[i - 3] = 0
    } else {
      pixels[i] -= drop
    }
  }
  ppiCtx.putImageData(image, 0, 0)
}

/** 只画本次新增径向，叠到 ppi 上。ppm 按 CRT 圆半径对应产品最大距离。 */
function drawRadials(radials) {
  const product = latestProdData()
  if (!product || !radials.length || !props.colors.length || ppi.width <= 0 || !(product.Range > 0) || !(product.RangeReso > 0)) return
  const width = ppi.width
  const height = ppi.height
  painter.setSize(width, height)
  painter.setCenter(width / 2, height / 2)
  painter.setAngleReso(props.angleReso)
  painter.setRangeReso(product.RangeReso)
  painter.setStartRange(product.StartRange || 0)
  painter.setMaxRange(product.Range)
  painter.ppm = Math.min(width, height) / 2 / product.Range
  painter.drawImage(scratchCtx, { ProdData: radials }, props.colors)
  ppiCtx.drawImage(scratchCanvas, 0, 0)
}

/** 解压并入队。同方位下一圈内容会变，必须每次重解压。 */
function enqueueRadial(productData) {
  if (!productData || productData.error) return
  for (const cut of productData.ProdData || []) {
    for (const radial of cut.CutData || []) {
      if (radial?.Az == null || radial.Data == null) continue
      const unpacked = painter.decompressAllData({ ProdData: [radial] }).ProdData[0]
      if (!unpacked?.DecompressedData?.length) continue
      echo.pendingRadials.push(unpacked)
    }
  }
}

function enqueueRadials(payload) {
  if (!painter || !payload) return
  if (Array.isArray(payload)) payload.forEach(enqueueRadial)
  else enqueueRadial(payload)
}

/** 先衰减旧回波，再画待画径向，最后拷到场景并画扫描线。 */
function render(dt = 0) {
  fade(dt)
  if (echo.pendingRadials.length) drawRadials(echo.pendingRadials.splice(0))
  const ctx = echoView?.context
  if (ctx?.canvas) {
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
    if (ppi.width) ctx.drawImage(ppi, 0, 0, ctx.canvas.width, ctx.canvas.height)
    echoView.paint()
  }
  paintSweep()
}

/** 视口变化时重算半径，并同步网格 / 产品层 / 扫描层尺寸。 */
function layout() {
  const view = viewRef.value
  if (!view || !leafer) return
  const width = view.clientWidth
  const height = view.clientHeight
  if (width <= 0 || height <= 0) return

  leafer.resize({ width, height })
  world.x = width / 2
  world.y = height / 2

  const radius = Math.min(width, height) * SCOPE_RATIO
  const size = Math.round(radius * 2)
  sweepView.width = echoView.width = size
  sweepView.height = echoView.height = size

  const pixelWidth = echoView.context?.canvas?.width || size
  const pixelHeight = echoView.context?.canvas?.height || size
  if (ppi.width !== pixelWidth || ppi.height !== pixelHeight) {
    const oldPpi = document.createElement('canvas')
    oldPpi.width = ppi.width
    oldPpi.height = ppi.height
    if (oldPpi.width) oldPpi.getContext('2d').drawImage(ppi, 0, 0)
    ppi.width = scratchCanvas.width = pixelWidth
    ppi.height = scratchCanvas.height = pixelHeight
    if (oldPpi.width) ppiCtx.drawImage(oldPpi, 0, 0, pixelWidth, pixelHeight)
  }

  crossH.points = [-radius, 0, radius, 0]
  crossV.points = [0, -radius, 0, radius]
  syncRings(radius)
  render(0)
}

/** 扫描针按墙钟外推；拉数节拍走 scheduleAzChange。切后台后单帧间隔限制在 48ms。 */
function tick(timestamp) {
  if (!leafer) return
  const dt = echo.lastFadeTs ? Math.min(48, timestamp - echo.lastFadeTs) : 16
  echo.lastFadeTs = timestamp
  if (props.running) {
    scan.az = currentAzimuth()
    render(dt)
  } else {
    render(0)
  }
  requestAnimationFrame(tick)
}

watch(
  () => [props.az, props.omega, props.startTime, props.angleReso],
  syncScanClock,
  { immediate: true }
)

watch(
  () => props.prodData,
  (payload) => enqueueRadials(payload),
  { immediate: true }
)

watch(
  () => props.running,
  (running) => {
    if (!leafer) return
    if (running) {
      syncScanClock()
      emit('az-change', scan.az)
    } else {
      resetEcho()
    }
  }
)

onMounted(() => {
  const view = viewRef.value
  painter = new ReverseRadialPainter()
  ppi = document.createElement('canvas')
  ppiCtx = ppi.getContext('2d', { alpha: true, willReadFrequently: true })
  scratchCanvas = document.createElement('canvas')
  scratchCtx = scratchCanvas.getContext('2d', { willReadFrequently: true })

  leafer = new Leafer({ view, fill: '#000' })
  world = new Group({ hittable: false })
  rings = new Group()
  echoView = new Canvas({ around: 'center', pixelRatio: 1 })
  sweepView = new Canvas({
    around: 'center',
    pixelRatio: Math.min(window.devicePixelRatio || 1, 2)
  })
  crossH = new Line({ stroke: CROSS_STROKE, strokeWidth: 1 })
  crossV = new Line({ stroke: CROSS_STROKE, strokeWidth: 1 })
  world.addMany(echoView, sweepView, rings, crossH, crossV)
  leafer.add(world)

  enqueueRadials(props.prodData)
  syncScanClock()
  if (props.running) emit('az-change', scan.az)
  scheduleAzChange()
  resizeObserver = new ResizeObserver(layout)
  resizeObserver.observe(view)
  layout()
  requestAnimationFrame(tick)
})

onUnmounted(() => {
  clearTimeout(azChangeTimer)
  resizeObserver?.disconnect()
  leafer?.destroy()
  leafer = null
  painter = null
  echo.pendingRadials.length = 0
})
</script>

<style scoped>
.radar-scan {
  display: block;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: #000;
  color-scheme: dark;
}

.radar-scan::after {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: repeating-linear-gradient(
    to bottom,
    transparent 0 2px,
    rgba(0, 0, 0, 0.18) 2px 3px
  );
  opacity: 0.45;
}
</style>
