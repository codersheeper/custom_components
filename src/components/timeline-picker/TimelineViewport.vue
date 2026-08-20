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
          @mousedown.stop="startDragRangeHandle('left', $event)"
        >
          <el-icon><Rank /></el-icon>
        </div>
        <div
          class="timeline-track__range-handle timeline-track__range-handle--right"
          @mousedown.stop="startDragRangeHandle('right', $event)"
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
  },
  /** 时间步进粒度（分钟），用于节点切换与播放 */
  step: {
    type: Number,
    default: 1
  }
})

const emit = defineEmits(['time-change', 'range-change'])

/** 无有效节点时为 empty 态 */
const isEmpty = computed(() => props.nodes.length === 0)

/** 当前节点在 nodes 中的索引 */
const currentNodeIndex = ref(0)

/** 刻度 / 节点 / 游标绘制画布 */
const trackCanvas = ref(null)
/** 轨道容器，用于鼠标坐标换算 */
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
/** 按下手柄时，鼠标分钟与边界分钟的差值，避免拖拽瞬间跳位 */
let rangeDragGrabOffset = 0

/** 范围起始分钟，默认 08:00 */
const rangeStart = ref(480)
/** 范围结束分钟，默认 12:00 */
const rangeEnd = ref(720)

/** 范围内有效节点在 nodes 中的索引 */
const rangeNodeIndices = computed(() => {
  if (!props.rangeEnabled || rangeStart.value === null || rangeEnd.value === null) {
    return []
  }
  const start = rangeStart.value
  const end = rangeEnd.value
  const indices = []
  props.nodes.forEach((node, i) => {
    if (node.minute >= start && node.minute <= end) indices.push(i)
  })
  return indices
})

/** 范围内是否有可循环播放的节点 */
const hasRangeNodes = computed(() => rangeNodeIndices.value.length > 0)

/** 当前选中分钟（可含秒小数），无节点时为 null */
const currentMinute = computed(() => {
  if (isEmpty.value) return null
  const idx = Math.min(currentNodeIndex.value, props.nodes.length - 1)
  return props.nodes[idx]?.minute ?? null
})

/** 当前选中 Unix 时间戳（秒），无节点时为 null */
const currentTimestamp = computed(() => {
  if (isEmpty.value) return null
  const idx = Math.min(currentNodeIndex.value, props.nodes.length - 1)
  return props.nodes[idx]?.ts ?? null
})

/** 当前选中节点的强对流天气类型 */
const currentWeather = computed(() => {
  if (isEmpty.value) return []
  const idx = Math.min(currentNodeIndex.value, props.nodes.length - 1)
  return props.nodes[idx]?.weather ?? []
})

/** 将 Unix 秒格式化为 HH:mm:ss */
function formatTimestampToTime(ts) {
  if (ts === null || ts === undefined) return '--:--:--'
  return moment.unix(ts).format('HH:mm:ss')
}

/** 抛出当前选中状态 */
function emitChange() {
  emit('time-change', {
    minute: currentMinute.value,
    timestamp: currentTimestamp.value,
    weather: currentWeather.value,
    time: isEmpty.value ? null : formatTimestampToTime(currentTimestamp.value)
  })
}

/** 吸附到最近有效节点 */
function setCurrentMinute(minute) {
  if (isEmpty.value) return

  const list = props.nodes
  let bestIdx = 0
  let bestDist = Infinity
  for (let i = 0; i < list.length; i++) {
    const dist = Math.abs(list[i].minute - minute)
    if (dist < bestDist) {
      bestDist = dist
      bestIdx = i
    }
  }
  currentNodeIndex.value = bestIdx
}

/** 跳到范围内第一个数据点，成功返回 true */
function jumpToRangeStart() {
  if (!hasRangeNodes.value) return false
  currentNodeIndex.value = rangeNodeIndices.value[0]
  return true
}

/** 查找节点索引，direction：-1 向前 / 1 向后 */
function findNodeIndexByMinute(target, direction) {
  const list = props.nodes
  if (!list.length) return 0

  if (direction < 0) {
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].minute <= target) return i
    }
    return 0
  }

  for (let i = 0; i < list.length; i++) {
    if (list[i].minute >= target) return i
  }
  return list.length - 1
}

/** 步进节点，dir：-1 上一个 / 1 下一个；范围开启时在区间内循环 */
function stepNode(dir) {
  if (isEmpty.value) return

  if (props.rangeEnabled && hasRangeNodes.value) {
    const indices = rangeNodeIndices.value
    let pos = indices.indexOf(currentNodeIndex.value)
    if (pos < 0) {
      currentNodeIndex.value = dir > 0 ? indices[0] : indices[indices.length - 1]
      return
    }
    pos = (pos + dir + indices.length) % indices.length
    currentNodeIndex.value = indices[pos]
    return
  }

  const target = (currentMinute.value ?? 0) + dir * props.step
  currentNodeIndex.value = findNodeIndexByMinute(target, dir)
}

/** 播放单步推进；范围开启时在区间内循环，否则到达末尾返回 false */
function advancePlayStep() {
  if (isEmpty.value) return false

  if (props.rangeEnabled && hasRangeNodes.value) {
    const indices = rangeNodeIndices.value
    const pos = indices.indexOf(currentNodeIndex.value)
    if (pos < 0) {
      currentNodeIndex.value = indices[0]
      return true
    }
    currentNodeIndex.value = indices[(pos + 1) % indices.length]
    return true
  }

  const target = (currentMinute.value ?? 0) + props.step
  const nextIdx = findNodeIndexByMinute(target, 1)
  if (nextIdx <= currentNodeIndex.value) return false
  currentNodeIndex.value = nextIdx
  return true
}

/** 跳到当天第一个节点 */
function jumpToFirst() {
  if (isEmpty.value) return
  currentNodeIndex.value = 0
}

/** 跳到当天最后一个节点 */
function jumpToLast() {
  if (isEmpty.value) return
  currentNodeIndex.value = props.nodes.length - 1
}

/** 向父组件抛出当前范围 { start, end }（绝对分钟）；仅手柄 mouseup 时调用 */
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
    (currentMinute.value ?? 0) < viewStartMinute.value ||
    (currentMinute.value ?? 0) > viewStartMinute.value + viewSpanMinutes.value
  ) {
    viewStartMinute.value = clampViewStart(
      (currentMinute.value ?? 0) - viewSpanMinutes.value / 2,
      viewSpanMinutes.value
    )
  }
}

/** 播放模式下，游标接近右边界时渐进平移视口 */
const autoFollowViewport = () => {
  if ((currentMinute.value ?? 0) > viewStartMinute.value + viewSpanMinutes.value * 0.8) {
    viewStartMinute.value = Math.min(
      TOTAL_MINUTES - viewSpanMinutes.value,
      viewStartMinute.value + viewSpanMinutes.value * 0.2
    )
  }
}

/** 将视口居中到当前分钟（初始化时使用） */
const centerOnCurrentMinute = () => {
  viewStartMinute.value = clampViewStart(
    (currentMinute.value ?? 0) - viewSpanMinutes.value / 2,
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

  // 视口越窄（放大越多），主/次刻度间隔越小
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

  // 基线
  ctx.beginPath()
  ctx.strokeStyle = '#e2e8f0'
  ctx.lineWidth = 2
  ctx.moveTo(edgePad, baselineY)
  ctx.lineTo(width - edgePad, baselineY)
  ctx.stroke()

  // 有效节点：有天气为红点，否则蓝点；当前选中由游标表示
  for (const node of props.nodes) {
    if (node.minute === (currentMinute.value ?? 0)) continue
    if (node.minute < startM || node.minute > startM + spanM) continue
    const x = minuteToX(node.minute)
    ctx.beginPath()
    ctx.fillStyle = node.weather?.length ? '#ef4444' : '#93c5fd'
    ctx.arc(x, nodeY, 2, 0, Math.PI * 2)
    ctx.fill()
  }

  // 当前选中游标（上下短横 + 竖线）
  if (!isEmpty.value) {
    const cursorX = minuteToX((currentMinute.value ?? 0))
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

/** 将轨道上的鼠标 X 按当前视口比例换成绝对分钟，并四舍五入到整分钟 */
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

/** 按下轨道：吸附游标，并准备拖拽平移视口 */
const onMouseDown = (e) => {
  if (isEmpty.value) return

  clearWeatherHover()

  const rect = e.currentTarget.getBoundingClientRect()
  const offsetX = e.clientX - rect.left

  isDraggingTimeline.value = true
  dragStartX = e.clientX
  dragStartViewStart = viewStartMinute.value

  setCurrentMinute(getMinuteByEventX(offsetX, rect.width))
  nextTick(drawTimeline)
}

/** 按当前鼠标位置更新范围左右边界 */
const updateRangeFromPointer = (e) => {
  if (!draggingRangeHandle || !trackContainer.value) return
  const rect = trackContainer.value.getBoundingClientRect()
  const m = getMinuteByEventX(e.clientX - rect.left, rect.width) - rangeDragGrabOffset
  if (draggingRangeHandle === 'left') {
    rangeStart.value = Math.max(0, Math.min(m, rangeEnd.value - 1))
  } else {
    rangeEnd.value = Math.min(TOTAL_MINUTES - 1, Math.max(m, rangeStart.value + 1))
  }
}

/** 结束范围手柄拖拽（仅 mouseup 时抛出 range-change） */
const stopRangeHandleDrag = () => {
  if (!draggingRangeHandle) return
  draggingRangeHandle = null
  rangeDragGrabOffset = 0
  window.removeEventListener('mousemove', onRangeHandleMouseMove)
  window.removeEventListener('mouseup', onRangeHandleMouseUp)
  emitRangeChange()
}

const onRangeHandleMouseMove = (e) => {
  e.preventDefault()
  updateRangeFromPointer(e)
}

const onRangeHandleMouseUp = () => {
  stopRangeHandleDrag()
}

/** 开始拖拽范围手柄 */
const startDragRangeHandle = (side, e) => {
  draggingRangeHandle = side
  clearWeatherHover()
  const rect = trackContainer.value.getBoundingClientRect()
  const mouseM = getMinuteByEventX(e.clientX - rect.left, rect.width)
  rangeDragGrabOffset = mouseM - (side === 'left' ? rangeStart.value : rangeEnd.value)
  window.addEventListener('mousemove', onRangeHandleMouseMove)
  window.addEventListener('mouseup', onRangeHandleMouseUp)
}

/** 移动：平移视口或更新天气 hover */
const onMouseMove = (e) => {
  if (draggingRangeHandle) return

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

/** 释放：结束时间轴平移拖拽 */
const onMouseUp = () => {
  isDraggingTimeline.value = false
}

/** 鼠标离开轨道 */
const onTrackMouseLeave = () => {
  clearWeatherHover()
}

/** 切换缩放等级：以当前选中分钟为中心收窄/放宽视口，范围起止分钟不变 */
const handleZoomChange = (level) => {
  const newSpan = ZOOM_SPAN_MAP[level] || TOTAL_MINUTES
  viewSpanMinutes.value = newSpan
  viewStartMinute.value = clampViewStart(
    (currentMinute.value ?? 0) - newSpan / 2,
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

// 选中节点变化时通知父组件，并更新视口
watch(
  currentMinute,
  () => {
    emitChange()
    if (props.autoFollow) {
      if (
        (currentMinute.value ?? 0) < viewStartMinute.value ||
        (currentMinute.value ?? 0) > viewStartMinute.value + viewSpanMinutes.value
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

// 有效节点列表变化后校正索引并重绘
watch(
  () => props.nodes,
  () => {
    if (isEmpty.value) {
      currentNodeIndex.value = 0
    } else {
      currentNodeIndex.value = Math.min(currentNodeIndex.value, props.nodes.length - 1)
    }
    nextTick(drawTimeline)
  }
)

onMounted(async () => {
  centerOnCurrentMinute()
  await nextTick()
  drawTimeline()
  window.addEventListener('resize', drawTimeline)
})

onUnmounted(() => {
  window.removeEventListener('resize', drawTimeline)
  window.removeEventListener('mousemove', onRangeHandleMouseMove)
  window.removeEventListener('mouseup', onRangeHandleMouseUp)
})

defineExpose({
  setCurrentMinute,
  jumpToRangeStart,
  findNodeIndexByMinute,
  stepNode,
  advancePlayStep,
  jumpToFirst,
  jumpToLast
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
