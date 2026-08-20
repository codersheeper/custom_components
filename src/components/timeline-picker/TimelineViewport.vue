<template>
  <div class="timeline-track" :class="{ 'is-empty': isEmpty }">
    <div
      ref="trackContainer"
      class="timeline-track__canvas-wrap"
      @mousedown="onMouseDown"
      @mousemove="onMouseMove"
      @mouseup="onMouseUp"
      @mouseleave="onTrackMouseLeave"
      @wheel.prevent="onWheel"
    >
      <canvas ref="trackCanvas" class="timeline-track__canvas" />

      <div
        v-if="!isEmpty && rangeEnabled && rangeStart !== null && rangeEnd !== null"
        class="timeline-track__range"
        :style="rangeStyle"
      >
        <div
          class="timeline-track__range-handle timeline-track__range-handle--left"
          @mousedown.stop="startDragRangeHandle('left')"
        >
          <el-icon><Rank /></el-icon>
        </div>
        <div
          class="timeline-track__range-handle timeline-track__range-handle--right"
          @mousedown.stop="startDragRangeHandle('right')"
        >
          <el-icon><Rank /></el-icon>
        </div>
      </div>

      <div
        v-if="weatherTooltip"
        class="timeline-track__weather-tip"
        :style="weatherTooltipStyle"
      >
        <div class="timeline-track__weather-tip-time">{{ weatherTooltip.time }}</div>
        <ul class="timeline-track__weather-tip-list">
          <li v-for="label in weatherTooltip.labels" :key="label">{{ label }}</li>
        </ul>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue'
import moment from 'moment'
import { Rank } from '@element-plus/icons-vue'

defineOptions({ name: 'TimelineViewport' })

/** 缩放等级 → 视口跨度（分钟），等级 1 为全天，等级 6 为 30 分钟 */
const ZOOM_SPAN_MAP = {
  1: 1440,
  2: 720,
  3: 360,
  4: 180,
  5: 60,
  6: 30
}

/** 一天总分钟数（00:00 ~ 24:00） */
const TOTAL_MINUTES = 1440
/** Canvas 轨道两侧留白，用于刻度标签不被裁切 */
const CANVAS_EDGE_PAD = 18
/** 节点圆点 Y 坐标（与 drawTimeline 一致） */
const NODE_Y = 28
/** 天气点 hover 命中半径（px） */
const NODE_HIT_RADIUS = 7

/** 强对流天气类型中文名 */
const WEATHER_LABELS = {
  HI: '冰雹',
  TS: '雷暴大风',
  OHP: '强降水'
}

const props = defineProps({
  /** 当前选中时间（分钟，可含秒小数） */
  currentMinute: {
    type: Number,
    default: 0
  },
  /** 有效节点，项需包含 minute（可含秒小数）、ts 字段，weather 非空表示有强对流天气 */
  nodes: {
    type: Array,
    default: () => []
  },
  /** 是否显示范围选择 */
  rangeEnabled: {
    type: Boolean,
    default: false
  },
  /** 播放时自动跟随游标平移视口 */
  autoFollow: {
    type: Boolean,
    default: false
  }
})

const emit = defineEmits(['seek', 'range-change'])

/** 无有效节点时为 empty 态 */
const isEmpty = computed(() => props.nodes.length === 0)

const trackCanvas = ref(null)
const trackContainer = ref(null)

/** 天气点 hover 提示 */
const weatherTooltip = ref(null)

/** 天气提示框定位样式 */
const weatherTooltipStyle = computed(() => {
  if (!weatherTooltip.value) return {}
  return {
    left: `${weatherTooltip.value.x}px`,
    top: `${weatherTooltip.value.y}px`
  }
})

// --- 视口状态（组件内部维护） ---
/** 当前缩放等级（1-6），Ctrl + 滚轮切换 */
const zoomLevel = ref(1)
/** 可见窗口左边界对应的分钟数 */
const viewStartMinute = ref(0)
/** 可见窗口跨度（分钟），默认 1440 即全天 */
const viewSpanMinutes = ref(TOTAL_MINUTES)

/** 是否正在拖拽平移时间轴 */
const isDraggingTimeline = ref(false)
/** 拖拽起始时的鼠标 X 坐标 */
let dragStartX = 0
/** 拖拽起始时的 viewStartMinute */
let dragStartViewStart = 0
/** 正在拖拽的范围手柄：'left' | 'right' | null */
let draggingRangeHandle = null

/** 范围起始分钟，默认 08:00 */
const rangeStart = ref(480)
/** 范围结束分钟，默认 12:00 */
const rangeEnd = ref(720)

/** 向父组件抛出当前范围 { start, end } */
const emitRangeChange = () => {
  emit('range-change', { start: rangeStart.value, end: rangeEnd.value })
}

/** 范围选择高亮区域的 left / width 样式 */
const rangeStyle = computed(() => {
  if (rangeStart.value === null || rangeEnd.value === null) {
    return { display: 'none' }
  }
  const leftPct = Math.max(
    0,
    Math.min(
      100,
      ((rangeStart.value - viewStartMinute.value) / viewSpanMinutes.value) * 100
    )
  )
  const rightPct = Math.max(
    0,
    Math.min(
      100,
      ((rangeEnd.value - viewStartMinute.value) / viewSpanMinutes.value) * 100
    )
  )
  return {
    left: `${leftPct}%`,
    width: `${Math.max(0, rightPct - leftPct)}%`
  }
})

/** 将视口起始分钟限制在 [0, TOTAL_MINUTES - span] 内 */
const clampViewStart = (start, span) =>
  Math.max(0, Math.min(TOTAL_MINUTES - span, start))

/** 游标超出可见区域时，将视口居中到当前分钟 */
const ensureNodeInView = () => {
  if (
    props.currentMinute < viewStartMinute.value ||
    props.currentMinute > viewStartMinute.value + viewSpanMinutes.value
  ) {
    viewStartMinute.value = clampViewStart(
      props.currentMinute - viewSpanMinutes.value / 2,
      viewSpanMinutes.value
    )
  }
}

/** 播放模式下，游标接近右边界时渐进平移视口 */
const autoFollowViewport = () => {
  if (props.currentMinute > viewStartMinute.value + viewSpanMinutes.value * 0.8) {
    viewStartMinute.value = Math.min(
      TOTAL_MINUTES - viewSpanMinutes.value,
      viewStartMinute.value + viewSpanMinutes.value * 0.2
    )
  }
}

/** 将视口居中到当前分钟（初始化时使用） */
const centerOnCurrentMinute = () => {
  viewStartMinute.value = clampViewStart(
    props.currentMinute - viewSpanMinutes.value / 2,
    viewSpanMinutes.value
  )
}

/** 重绘 Canvas：刻度、基线、有效节点圆点、游标 */
const drawTimeline = () => {
  const canvas = trackCanvas.value
  if (!canvas) return

  const ctx = canvas.getContext('2d')
  const width = canvas.clientWidth
  const height = canvas.clientHeight
  const dpr = window.devicePixelRatio || 1

  canvas.width = width * dpr
  canvas.height = height * dpr
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, width, height)

  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)

  const startM = viewStartMinute.value
  const spanM = viewSpanMinutes.value
  const edgePad = CANVAS_EDGE_PAD
  const trackWidth = width - edgePad * 2
  const minuteToX = (minute) => edgePad + ((minute - startM) / spanM) * trackWidth

  const majorTickLen = 8
  const minorTickLen = 5
  const fineTickLen = 3
  const labelY = 18
  const baselineY = 22
  const nodeY = NODE_Y

  let majorInterval = 120
  let minorInterval = 30
  if (spanM <= 120) {
    majorInterval = 15
    minorInterval = 1
  } else if (spanM <= 360) {
    majorInterval = 60
    minorInterval = 10
  } else if (spanM <= 720) {
    majorInterval = 120
    minorInterval = 30
  }

  for (let m = 0; m <= TOTAL_MINUTES; m++) {
    if (m < startM || m > startM + spanM) continue

    const x = minuteToX(m)
    const isMajor = m % majorInterval === 0
    const isMinor = m % minorInterval === 0

    ctx.beginPath()
    ctx.lineWidth = isMajor ? 1.5 : 1

    if (isMajor) {
      ctx.strokeStyle = '#94a3b8'
      ctx.moveTo(x, 0)
      ctx.lineTo(x, majorTickLen)
    } else if (isMinor) {
      ctx.strokeStyle = '#cbd5e1'
      ctx.moveTo(x, 0)
      ctx.lineTo(x, minorTickLen)
    } else if (spanM <= 180) {
      ctx.strokeStyle = '#e2e8f0'
      ctx.moveTo(x, 0)
      ctx.lineTo(x, fineTickLen)
    }
    ctx.stroke()

    if (isMajor) {
      const h = Math.floor(m / 60)
      const min = m % 60
      const timeStr = `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`

      ctx.fillStyle = '#64748b'
      ctx.font = '10px monospace'
      ctx.textAlign = 'center'
      ctx.fillText(timeStr, x, labelY)
    }
  }

  ctx.beginPath()
  ctx.strokeStyle = '#e2e8f0'
  ctx.lineWidth = 2
  ctx.moveTo(edgePad, baselineY)
  ctx.lineTo(width - edgePad, baselineY)
  ctx.stroke()

  for (const node of props.nodes) {
    if (node.minute === props.currentMinute) continue
    if (node.minute < startM || node.minute > startM + spanM) continue
    const x = minuteToX(node.minute)
    ctx.beginPath()
    ctx.fillStyle = node.weather?.length ? '#ef4444' : '#93c5fd'
    ctx.arc(x, nodeY, 2, 0, Math.PI * 2)
    ctx.fill()
  }

  if (!isEmpty.value) {
    const cursorX = minuteToX(props.currentMinute)
    const tickHalf = 7
    ctx.strokeStyle = '#2563eb'
    ctx.lineWidth = 2
    ctx.lineCap = 'round'

    ctx.beginPath()
    ctx.moveTo(cursorX - tickHalf, 1)
    ctx.lineTo(cursorX + tickHalf, 1)
    ctx.stroke()

    ctx.beginPath()
    ctx.moveTo(cursorX, 2)
    ctx.lineTo(cursorX, height - 2)
    ctx.stroke()

    ctx.beginPath()
    ctx.moveTo(cursorX - tickHalf, height - 1)
    ctx.lineTo(cursorX + tickHalf, height - 1)
    ctx.stroke()
  }
}

/** 将鼠标位置的 X 坐标转换为分钟数 */
const getMinuteByEventX = (offsetX, elementWidth) => {
  const ratio = offsetX / elementWidth
  const targetM = viewStartMinute.value + ratio * viewSpanMinutes.value
  return Math.max(0, Math.min(TOTAL_MINUTES - 1, Math.round(targetM)))
}

/** 节点时间格式化为 HH:mm:ss */
function formatNodeTime(node) {
  if (node.ts != null) {
    return moment.unix(node.ts).format('HH:mm:ss')
  }
  return moment()
    .startOf('day')
    .add(Math.round(node.minute * 60), 'seconds')
    .format('HH:mm:ss')
}

/** 获取当前视口下的 minute → canvas X 转换 */
function getMinuteToX(width) {
  const startM = viewStartMinute.value
  const spanM = viewSpanMinutes.value
  const edgePad = CANVAS_EDGE_PAD
  const trackWidth = width - edgePad * 2
  return (minute) => edgePad + ((minute - startM) / spanM) * trackWidth
}

/** 更新天气点 hover 提示 */
function updateWeatherHover(e) {
  if (isEmpty.value || isDraggingTimeline.value || draggingRangeHandle) {
    weatherTooltip.value = null
    return
  }

  const canvas = trackCanvas.value
  if (!canvas || !trackContainer.value) return

  const rect = trackContainer.value.getBoundingClientRect()
  const offsetX = e.clientX - rect.left
  const offsetY = e.clientY - rect.top
  const canvasX = offsetX + CANVAS_EDGE_PAD
  const minuteToX = getMinuteToX(canvas.clientWidth)
  const startM = viewStartMinute.value
  const spanM = viewSpanMinutes.value

  let hitNode = null
  let hitDist = NODE_HIT_RADIUS

  for (const node of props.nodes) {
    if (!node.weather?.length) continue
    if (node.minute < startM || node.minute > startM + spanM) continue

    const dist = Math.hypot(canvasX - minuteToX(node.minute), offsetY - NODE_Y)
    if (dist <= hitDist) {
      hitDist = dist
      hitNode = node
    }
  }

  if (!hitNode) {
    weatherTooltip.value = null
    return
  }

  weatherTooltip.value = {
    x: offsetX,
    y: offsetY - 8,
    time: formatNodeTime(hitNode),
    labels: hitNode.weather.map((code) => WEATHER_LABELS[code] || code)
  }
}

/** 清除天气 hover 提示 */
function clearWeatherHover() {
  weatherTooltip.value = null
}

/** 按下：定位游标并开始记录拖拽起点 */
const onMouseDown = (e) => {
  if (isEmpty.value) return

  clearWeatherHover()

  const rect = e.currentTarget.getBoundingClientRect()
  const offsetX = e.clientX - rect.left

  isDraggingTimeline.value = true
  dragStartX = e.clientX
  dragStartViewStart = viewStartMinute.value

  emit('seek', getMinuteByEventX(offsetX, rect.width))
  nextTick(drawTimeline)
}

/** 移动：拖拽范围手柄、平移视口或更新天气 hover */
const onMouseMove = (e) => {
  if (draggingRangeHandle) {
    clearWeatherHover()
    const rect = trackContainer.value.getBoundingClientRect()
    const offsetX = e.clientX - rect.left
    const m = getMinuteByEventX(offsetX, rect.width)
    if (draggingRangeHandle === 'left') {
      if (m < rangeEnd.value) rangeStart.value = m
    } else if (m > rangeStart.value) {
      rangeEnd.value = m
    }
    return
  }

  if (!isDraggingTimeline.value) {
    updateWeatherHover(e)
    return
  }

  if (isEmpty.value) return

  clearWeatherHover()

  const dx = e.clientX - dragStartX
  const rect = trackContainer.value.getBoundingClientRect()
  const pxPerMinute = rect.width / viewSpanMinutes.value
  const minuteDelta = -dx / pxPerMinute

  viewStartMinute.value = clampViewStart(
    dragStartViewStart + minuteDelta,
    viewSpanMinutes.value
  )
}

/** 释放：结束拖拽状态 */
const onMouseUp = () => {
  isDraggingTimeline.value = false
  draggingRangeHandle = null
}

/** 鼠标离开轨道 */
const onTrackMouseLeave = () => {
  clearWeatherHover()
  onMouseUp()
}

/** 切换缩放等级，以当前分钟为中心调整视口 */
const handleZoomChange = (level) => {
  const newSpan = ZOOM_SPAN_MAP[level] || TOTAL_MINUTES
  viewSpanMinutes.value = newSpan
  viewStartMinute.value = clampViewStart(
    props.currentMinute - newSpan / 2,
    newSpan
  )
}

/** 滚轮：Ctrl + 滚轮缩放，普通滚轮平移视口 */
const onWheel = (e) => {
  if (isEmpty.value) return

  if (e.ctrlKey) {
    zoomLevel.value =
      e.deltaY < 0
        ? Math.min(6, zoomLevel.value + 1)
        : Math.max(1, zoomLevel.value - 1)
    handleZoomChange(zoomLevel.value)
    return
  }

  const deltaM = (e.deltaY > 0 ? 30 : -30) * (viewSpanMinutes.value / TOTAL_MINUTES)
  viewStartMinute.value = clampViewStart(
    viewStartMinute.value + deltaM,
    viewSpanMinutes.value
  )
}

/** 开始拖拽范围选择手柄 */
const startDragRangeHandle = (side) => {
  draggingRangeHandle = side
}

// 范围变化时同步给父组件
watch([rangeStart, rangeEnd], () => {
  emitRangeChange()
}, { immediate: true })

// 游标变化时更新视口并重绘；超出可见区域时拉回
watch(
  () => props.currentMinute,
  () => {
    if (props.autoFollow) {
      if (
        props.currentMinute < viewStartMinute.value ||
        props.currentMinute > viewStartMinute.value + viewSpanMinutes.value
      ) {
        ensureNodeInView()
      } else {
        autoFollowViewport()
      }
    } else {
      ensureNodeInView()
    }
    nextTick(drawTimeline)
  }
)

// 视口平移/缩放后重绘
watch(
  () => [viewStartMinute.value, viewSpanMinutes.value],
  () => {
    clearWeatherHover()
    nextTick(drawTimeline)
  }
)

// 有效节点列表变化后重绘
watch(
  () => props.nodes,
  () => {
    nextTick(drawTimeline)
  }
)

onMounted(async () => {
  centerOnCurrentMinute()
  await nextTick()
  console.log('onMounted', props.nodes)
  drawTimeline()
  window.addEventListener('resize', drawTimeline)
})

onUnmounted(() => {
  window.removeEventListener('resize', drawTimeline)
})
</script>

<style scoped>
.timeline-track {
  --timeline-canvas-edge-pad: 18px;
  position: relative;
  width: 100%;
  min-width: 0;
  padding: 0 7px;
  overflow: visible;
  user-select: none;
}

.timeline-track.is-empty .timeline-track__canvas-wrap {
  cursor: not-allowed;
  opacity: 0.5;
}

.timeline-track__canvas-wrap {
  position: relative;
  width: 100%;
  height: 36px;
  overflow: visible;
  cursor: crosshair;
  background: transparent;
  border-top: 1px solid #e2e8f0;
}

.timeline-track__canvas {
  position: absolute;
  top: 0;
  left: calc(-1 * var(--timeline-canvas-edge-pad, 18px));
  display: block;
  width: calc(100% + 2 * var(--timeline-canvas-edge-pad, 18px));
  height: 100%;
}

.timeline-track__range {
  position: absolute;
  top: 0;
  bottom: 0;
  background: rgb(59 130 246 / 0.15);
  border-left: 2px solid #2563eb;
  border-right: 2px solid #2563eb;
  pointer-events: none;
  transition: all 75ms;
}

.timeline-track__range-handle {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-size: 8px;
  background: #2563eb;
  cursor: ew-resize;
  pointer-events: auto;
}

.timeline-track__range-handle--left {
  left: 0;
}

.timeline-track__range-handle--right {
  right: 0;
}

.timeline-track__weather-tip {
  position: absolute;
  z-index: 30;
  pointer-events: none;
  transform: translate(-50%, -100%);
  padding: 6px 8px;
  min-width: 72px;
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  box-shadow: 0 8px 16px rgb(15 23 42 / 0.12);
}

.timeline-track__weather-tip-time {
  margin-bottom: 4px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11px;
  font-weight: 700;
  color: #2563eb;
  white-space: nowrap;
}

.timeline-track__weather-tip-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.timeline-track__weather-tip-list li {
  font-size: 11px;
  line-height: 1.5;
  color: #dc2626;
  white-space: nowrap;
}
</style>
